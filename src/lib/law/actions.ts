"use server";

// Server Actions for the legal library. The first argument says whose library: null for the shared
// one (platform admins), an agency's slug for its own (agency admins). requireLawOwner checks it.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { aiErrorMessage } from "@/lib/ai/gateway";
import { recordAudit } from "@/lib/audit";
import { recheckAfter, recheckNote } from "@/lib/compliance/recheck";
import { ExtractionError, READ_FAILED, extractText } from "@/lib/ingest/extract";
import { DOCUMENT_MIME_TYPES, LIBRARY_BUCKET, MAX_UPLOAD_BYTES } from "@/lib/library/storage";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage, invalid } from "@/lib/validation";
import { cleanTopics, editedElementsSchema, toElements } from "./analysis";
import { LawAnalysisError, draftCaseBrief } from "./analyze";
import { caseCitationKey } from "./citations";
import { CourtListenerError, fetchCourtName, fetchOpinionText, lookupCitation, type CaseMatch } from "./courtlistener";
import { indexCase, loadOpinionText, refreshCaseSummary } from "./ingest-case";
import { embedLawSections, indexLawSource } from "./ingest-law";
import { LAW_DETAIL_PAGES } from "./law-details";
import { readLawDetails } from "./read-law-details";
import { ownedBy, requireLawOwner, type Db, type LawOwner } from "./owner";
import { StatuteParseError } from "./parse-statutes";
import { caseFilePath, lawFilePath } from "./paths";
import { JURISDICTIONS } from "./types";

type LibrarySlug = string | null;

function refresh(slug: LibrarySlug) {
  if (slug === null) revalidatePath("/platform", "layout");
  else revalidatePath(`/a/${slug}`, "layout");
}

const jurisdiction = z.string().refine((v) => v in JURISDICTIONS, "Choose a state, or United States for federal law.");
const optionalDate = z.iso.date("Enter a valid date.").nullable();

const uploadSchema = z.object({
  uploadId: z.uuid(),
  fileName: z.string().min(1).max(255),
  mimeType: z.enum(DOCUMENT_MIME_TYPES, "Upload a PDF, Word (.docx) or plain-text file."),
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES, "Files can be up to 50 MB."),
});
export type UploadInput = z.input<typeof uploadSchema>;

/** True when the browser's upload to this path finished. */
async function uploaded(supabase: Db, path: string): Promise<boolean> {
  const at = path.lastIndexOf("/");
  const { data } = await supabase.storage.from(LIBRARY_BUCKET).list(path.slice(0, at), { limit: 10 });
  return !!data?.some((o) => o.name === path.slice(at + 1));
}

const inUse = "Agencies are training on this, so it can't be deleted. Archive it instead: it's hidden from new selections, and current training keeps working.";
const inUseHere = "Your training set uses this, so it can't be deleted. Remove it from the training set first, or archive it.";

// ---------------------------------------------------------------------------------------------
// Statutes and ordinances
// ---------------------------------------------------------------------------------------------
const sourceDetails = z
  .object({
    title: z.string().trim().min(1, "Give it a title.").max(200),
    level: z.enum(["federal", "state", "county", "municipal"]),
    jurisdiction,
    county: z.string().trim().max(80).default(""),
    city: z.string().trim().max(80).default(""),
    citationPrefix: z.string().trim().max(60),
    sectionExample: z.string().trim().max(40),
    versionLabel: z.string().trim().max(60),
    effectiveOn: optionalDate,
  })
  .refine((v) => (v.level === "federal") === (v.jurisdiction === "US"), {
    path: ["jurisdiction"],
    message: "Federal law goes with United States; everything else needs its state.",
  });
export type LawSourceDetails = z.input<typeof sourceDetails>;

const detailColumns = (d: z.infer<typeof sourceDetails>) => ({
  title: d.title,
  level: d.level,
  jurisdiction: d.jurisdiction,
  // State and federal law belong to no one place in the state.
  county: d.level === "county" || d.level === "municipal" ? d.county : "",
  city: d.level === "municipal" ? d.city : "",
  citation_prefix: d.citationPrefix,
  section_example: d.sectionExample,
  version_label: d.versionLabel,
  effective_on: d.effectiveOn,
});

/** Records a code or ordinance file the browser has already uploaded. */
export async function recordLawSource(slug: LibrarySlug, id: string, details: LawSourceDetails, file: UploadInput): Promise<ActionState> {
  const owner = await requireLawOwner(slug);
  const parsedId = z.uuid().safeParse(id);
  const parsedDetails = sourceDetails.safeParse(details);
  const parsedFile = uploadSchema.safeParse(file);
  if (!parsedDetails.success) return invalid(parsedDetails.error);
  if (!parsedId.success || !parsedFile.success) return { ok: false, message: parsedFile.error?.issues[0]?.message ?? "Reload the page and try again." };
  const f = parsedFile.data;
  const path = lawFilePath(owner.agencyId, parsedId.data, f.uploadId, f.fileName);

  const problem = missingPlace(owner, parsedDetails.data);
  if (problem) return problem;
  const supabase = await createClient();
  if (!(await uploaded(supabase, path))) return { ok: false, message: "The upload didn't finish. Try again." };
  const { error } = await supabase.from("law_sources").insert({
    id: parsedId.data,
    agency_id: owner.agencyId,
    ...detailColumns(parsedDetails.data),
    storage_path: path,
    file_name: f.fileName,
    mime_type: f.mimeType,
    size_bytes: f.sizeBytes,
    uploaded_by: owner.user.id,
  });
  if (error) {
    await supabase.storage.from(LIBRARY_BUCKET).remove([path]);
    return error.code === "23505" ? { ok: false, fieldErrors: { title: "There's already a source with that title." } } : { ok: false, message: dbErrorMessage(error, "Couldn't save the source.") };
  }
  refresh(slug);
  return { ok: true, message: `Uploaded "${parsedDetails.data.title}".` };
}

export async function updateLawSource(slug: LibrarySlug, id: string, details: LawSourceDetails): Promise<ActionState> {
  const owner = await requireLawOwner(slug);
  const parsed = sourceDetails.safeParse(details);
  if (!parsed.success) return invalid(parsed.error);
  const problem = missingPlace(owner, parsed.data);
  if (problem) return problem;
  const supabase = await createClient();
  const { data, error } = await ownedBy(supabase.from("law_sources").update(detailColumns(parsed.data)).eq("id", id), owner).select("id");
  if (error) {
    return error.code === "23505" ? { ok: false, fieldErrors: { title: "There's already a source with that title." } } : { ok: false, message: dbErrorMessage(error, "Couldn't save the changes.") };
  }
  if (!data?.length) return { ok: false, message: "That source no longer exists." };
  refresh(slug);
  return { ok: true, message: "Saved. Read the file again to apply a new citation format or section example." };
}

/** Points a source at a newer file. Reading it keeps every section that's still there. */
export async function replaceLawFile(slug: LibrarySlug, id: string, file: UploadInput, version: { versionLabel: string; effectiveOn: string | null }): Promise<ActionState> {
  const owner = await requireLawOwner(slug);
  const parsed = uploadSchema.safeParse(file);
  const parsedVersion = z.object({ versionLabel: z.string().trim().max(60), effectiveOn: optionalDate }).safeParse(version);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  if (!parsedVersion.success) return invalid(parsedVersion.error);
  const f = parsed.data;
  const supabase = await createClient();
  const { data: source } = await ownedBy(supabase.from("law_sources").select("id, storage_path").eq("id", id), owner).maybeSingle();
  if (!source) return { ok: false, message: "That source no longer exists." };
  const path = lawFilePath(owner.agencyId, source.id, f.uploadId, f.fileName);
  if (!(await uploaded(supabase, path))) return { ok: false, message: "The upload didn't finish. Try again." };

  const { error } = await supabase
    .from("law_sources")
    .update({
      storage_path: path,
      file_name: f.fileName,
      mime_type: f.mimeType,
      size_bytes: f.sizeBytes,
      version_label: parsedVersion.data.versionLabel,
      effective_on: parsedVersion.data.effectiveOn,
      uploaded_by: owner.user.id,
    })
    .eq("id", source.id);
  if (error) {
    await supabase.storage.from(LIBRARY_BUCKET).remove([path]);
    return { ok: false, message: dbErrorMessage(error, "Couldn't save the new file.") };
  }
  if (source.storage_path !== path) await supabase.storage.from(LIBRARY_BUCKET).remove([source.storage_path]);
  refresh(slug);
  return { ok: true, message: "Uploaded the new version." };
}

/** Shared local law has to say where it applies, or it would reach no one. */
function missingPlace(owner: LawOwner, d: { level: string; county?: string; city?: string }): ActionState | null {
  if (owner.agencyId !== null) return null;
  if (d.level === "municipal" && !d.city?.trim()) return { ok: false, fieldErrors: { city: "Say which city's law this is." }, message: "Say which city's law this is." };
  if (d.level === "county" && !d.county?.trim()) return { ok: false, fieldErrors: { county: "Say which county's or parish's law this is." }, message: "Say which county's or parish's law this is." };
  return null;
}

/** Records a law file from a bulk upload. What it is (title, whose law, how it's cited) is read from its first pages. */
export async function addLawFile(slug: LibrarySlug, id: string, file: UploadInput): Promise<ActionState & { title?: string }> {
  const owner = await requireLawOwner(slug);
  const parsedId = z.uuid().safeParse(id);
  const parsed = uploadSchema.safeParse(file);
  if (!parsedId.success || !parsed.success) return { ok: false, message: parsed.error?.issues[0]?.message ?? "Reload the page and try again." };
  const f = parsed.data;
  const path = lawFilePath(owner.agencyId, parsedId.data, f.uploadId, f.fileName);
  const supabase = await createClient();
  const drop = () => supabase.storage.from(LIBRARY_BUCKET).remove([path]);
  if (!(await uploaded(supabase, path))) return { ok: false, message: "The upload didn't finish. Try again." };

  let d;
  try {
    const { data: blob, error } = await supabase.storage.from(LIBRARY_BUCKET).download(path);
    if (error || !blob) throw new Error(`Couldn't read the file from storage: ${error?.message ?? "missing"}`);
    const { pages } = await extractText(new Uint8Array(await blob.arrayBuffer()), f.mimeType, { firstPages: LAW_DETAIL_PAGES });
    d = await readLawDetails(owner, f.fileName, pages);
  } catch (error) {
    await drop();
    if (error instanceof ExtractionError) return { ok: false, message: error.message };
    console.error("addLawFile failed", error);
    return { ok: false, message: READ_FAILED };
  }
  const details = sourceDetails.safeParse({ ...d, sectionExample: "" });
  const problem = details.success ? missingPlace(owner, details.data) : { ok: false, message: "It isn't clear whose law this is. Add it with its details filled in instead." };
  if (!details.success || problem) {
    await drop();
    return problem!;
  }
  const { error } = await supabase.from("law_sources").insert({
    id: parsedId.data,
    agency_id: owner.agencyId,
    ...detailColumns(details.data),
    storage_path: path,
    file_name: f.fileName,
    mime_type: f.mimeType,
    size_bytes: f.sizeBytes,
    uploaded_by: owner.user.id,
  });
  if (error) {
    await drop();
    return { ok: false, message: error.code === "23505" ? `"${d.title}" is already here. To replace it, open it and choose New version.` : dbErrorMessage(error, "Couldn't save the file.") };
  }
  return { ok: true, title: d.title };
}

export type SplitState = ActionState & { samples?: { citation: string; heading: string }[]; check?: string | null; toEmbed?: number };

/** Splits a law file into its sections. Search by meaning is added after, with finishLawSource. */
export async function splitLawSource(slug: LibrarySlug, id: string): Promise<SplitState> {
  const owner = await requireLawOwner(slug);
  const supabase = await createClient();
  try {
    const startedAt = Date.now();
    const r = await indexLawSource(supabase, owner, id);
    if (r.changed > 0 || r.keptRemoved > 0) recheckAfter(owner.agencyId, startedAt);
    refresh(slug);
    return { ok: true, message: `${r.sections.toLocaleString("en-US")} ${r.sections === 1 ? "section" : "sections"}`, samples: r.samples, check: r.check, toEmbed: r.toEmbed };
  } catch (error) {
    refresh(slug);
    if (error instanceof StatuteParseError || error instanceof ExtractionError) return { ok: false, message: error.message };
    return { ok: false, message: READ_FAILED };
  }
}

/** Adds search by meaning to the next few hundred sections. Call it until none are left. */
export async function finishLawSource(slug: LibrarySlug, id: string): Promise<ActionState & { left: number }> {
  const owner = await requireLawOwner(slug);
  try {
    const { left, warning } = await embedLawSections(await createClient(), owner, id);
    if (left === 0) refresh(slug);
    return { ok: true, left, message: warning ?? undefined };
  } catch (error) {
    console.error("finishLawSource failed", error);
    return { ok: false, left: 0, message: "Search by meaning isn't finished. Keyword search works; read the file again to finish it." };
  }
}

/** How long one request keeps adding search by meaning before leaving the rest for another. The limit is 300 seconds. */
const EMBED_UNTIL_MS = 180_000;

/** Reads the source's file and stores its sections. */
export async function readLawSource(slug: LibrarySlug, id: string): Promise<ActionState> {
  const owner = await requireLawOwner(slug);
  const supabase = await createClient();
  try {
    const startedAt = Date.now();
    const r = await indexLawSource(supabase, owner, id);
    // Reading again also finishes a book whose search by meaning was left part done.
    let warning: string | null = null;
    for (let left = r.toEmbed; left > 0; ) {
      if (Date.now() - startedAt > EMBED_UNTIL_MS) {
        warning = "Search by meaning isn't finished yet. Read it again to finish.";
        break;
      }
      ({ left, warning } = await embedLawSections(supabase, owner, id));
    }
    const changed = r.changed > 0 || r.keptRemoved > 0;
    if (changed) recheckAfter(owner.agencyId, startedAt);
    refresh(slug);
    const parts = [`Read ${r.sections.toLocaleString("en-US")} section${r.sections === 1 ? "" : "s"}`];
    if (r.added < r.sections) parts.push(`${r.added} new, ${r.changed} changed`);
    if (r.keptRemoved) parts.push(`${r.keptRemoved} no longer in the file but kept because training uses ${r.keptRemoved === 1 ? "it" : "them"}`);
    return { ok: true, message: `${parts.join(" · ")}.${warning ? ` ${warning}` : ""}${changed ? recheckNote() : ""}` };
  } catch (error) {
    refresh(slug);
    if (error instanceof StatuteParseError || error instanceof ExtractionError) return { ok: false, message: error.message };
    return { ok: false, message: READ_FAILED };
  }
}

export async function setLawSourceArchived(slug: LibrarySlug, id: string, archived: boolean): Promise<ActionState> {
  const owner = await requireLawOwner(slug);
  const supabase = await createClient();
  const { data, error } = await ownedBy(
    supabase.from("law_sources").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id),
    owner,
  ).select("id");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't save that.") };
  refresh(slug);
  return { ok: true, message: archived ? "Archived. Current training keeps working." : "Restored." };
}

export async function deleteLawSource(slug: LibrarySlug, id: string): Promise<ActionState> {
  const owner = await requireLawOwner(slug);
  const supabase = await createClient();
  const { data: source } = await ownedBy(supabase.from("law_sources").select("id, title, storage_path").eq("id", id), owner).maybeSingle();
  if (!source) return { ok: false, message: "That source no longer exists." };
  const { error } = await supabase.from("law_sources").delete().eq("id", source.id);
  if (error) return { ok: false, message: error.code === "23503" ? (slug === null ? inUse : inUseHere) : dbErrorMessage(error, "Couldn't delete it.") };
  recheckAfter(owner.agencyId);
  await supabase.storage.from(LIBRARY_BUCKET).remove([source.storage_path]);
  await recordAudit({ agencyId: owner.agencyId, actorId: owner.user.id, action: "law_source.deleted", targetType: "law_source", targetId: source.id, details: { title: source.title } });
  refresh(slug);
  return { ok: true, message: "Deleted." };
}

// ---------------------------------------------------------------------------------------------
// Case law
// ---------------------------------------------------------------------------------------------
const caseDetails = z.object({
  name: z.string().trim().min(1, "Enter the case name.").max(300),
  citation: z.string().trim().max(160),
  court: z.string().trim().max(160),
  jurisdiction,
  decidedOn: optionalDate,
});
export type CaseDetails = z.input<typeof caseDetails>;

const caseColumns = (d: z.infer<typeof caseDetails>) => ({
  name: d.name,
  citation: d.citation,
  citation_key: caseCitationKey(d.citation),
  court: d.court,
  jurisdiction: d.jurisdiction,
  decided_on: d.decidedOn,
});

const duplicateCase = (error: { code?: string } | null): ActionState | null =>
  error?.code === "23505" ? { ok: false, fieldErrors: { citation: "That citation is already in this library." }, message: "That citation is already in this library." } : null;

/** Records a case whose opinion the browser has already uploaded. */
export async function recordCase(slug: LibrarySlug, id: string, details: CaseDetails, file: UploadInput): Promise<ActionState> {
  const owner = await requireLawOwner(slug);
  const parsedId = z.uuid().safeParse(id);
  const parsedDetails = caseDetails.safeParse(details);
  const parsedFile = uploadSchema.safeParse(file);
  if (!parsedDetails.success) return invalid(parsedDetails.error);
  if (!parsedId.success || !parsedFile.success) return { ok: false, message: parsedFile.error?.issues[0]?.message ?? "Reload the page and try again." };
  const f = parsedFile.data;
  const path = caseFilePath(owner.agencyId, parsedId.data, f.uploadId, f.fileName);
  const supabase = await createClient();
  if (!(await uploaded(supabase, path))) return { ok: false, message: "The upload didn't finish. Try again." };
  const { error } = await supabase.from("case_law").insert({
    id: parsedId.data,
    agency_id: owner.agencyId,
    ...caseColumns(parsedDetails.data),
    storage_path: path,
    file_name: f.fileName,
    mime_type: f.mimeType,
    size_bytes: f.sizeBytes,
    uploaded_by: owner.user.id,
  });
  if (error) {
    await supabase.storage.from(LIBRARY_BUCKET).remove([path]);
    return duplicateCase(error) ?? { ok: false, message: dbErrorMessage(error, "Couldn't save the case.") };
  }
  refresh(slug);
  return { ok: true, message: `Added ${parsedDetails.data.name}.` };
}

export type ImportState = ActionState & { caseId?: string; matches?: Pick<CaseMatch, "clusterId" | "name" | "decidedOn">[] };

/**
 * Imports a case from CourtListener by citation. When several decisions share the citation, returns
 * them so the admin can choose, then runs again with that decision's id.
 */
export async function importCase(slug: LibrarySlug, input: { citation: string; jurisdiction: string; clusterId?: number }): Promise<ImportState> {
  const owner = await requireLawOwner(slug);
  const parsed = z
    .object({ citation: z.string().trim().min(5, "Enter a citation such as 392 U.S. 1.").max(120), jurisdiction, clusterId: z.number().int().positive().optional() })
    .safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { citation, clusterId } = parsed.data;
  const supabase = await createClient();

  const { data: existing } = await ownedBy(supabase.from("case_law").select("id, name").eq("citation_key", caseCitationKey(citation)), owner).limit(1);
  if (existing?.length) return { ok: false, message: `${existing[0].name} is already in this library.` };

  try {
    const matches = await lookupCitation(citation);
    const match = clusterId ? matches.find((m) => m.clusterId === clusterId) : matches.length === 1 ? matches[0] : undefined;
    if (!match) {
      if (matches.length === 0) return { ok: false, message: `CourtListener doesn't have ${citation}. Upload or paste the opinion instead.` };
      return { ok: false, message: "Several decisions share that citation. Choose one.", matches: matches.map(({ clusterId: id, name, decidedOn }) => ({ clusterId: id, name, decidedOn })) };
    }
    const text = await fetchOpinionText(match.clusterId);
    const court = await fetchCourtName(match.docketId);

    const id = crypto.randomUUID();
    const fileName = `${match.name || "opinion"}.txt`;
    const path = caseFilePath(owner.agencyId, id, crypto.randomUUID(), fileName);
    const bytes = new TextEncoder().encode(text);
    const { error: uploadError } = await supabase.storage.from(LIBRARY_BUCKET).upload(path, bytes, { contentType: "text/plain" });
    if (uploadError) throw new Error(`Couldn't store the opinion: ${uploadError.message}`);
    const key = caseCitationKey(citation);
    const { error } = await supabase.from("case_law").insert({
      id,
      agency_id: owner.agencyId,
      ...caseColumns({ name: (match.name || citation).slice(0, 300), citation, court, jurisdiction: parsed.data.jurisdiction, decidedOn: match.decidedOn }),
      other_citations: match.citations.filter((c) => caseCitationKey(c) !== key).map((c) => c.slice(0, 160)).slice(0, 30),
      origin: "courtlistener",
      source_url: match.url,
      storage_path: path,
      file_name: fileName.slice(0, 255),
      mime_type: "text/plain",
      size_bytes: bytes.length,
      uploaded_by: owner.user.id,
    });
    if (error) {
      await supabase.storage.from(LIBRARY_BUCKET).remove([path]);
      return duplicateCase(error) ?? { ok: false, message: dbErrorMessage(error, "Couldn't save the case.") };
    }
    refresh(slug);
    return { ok: true, message: `Imported ${match.name}.`, caseId: id };
  } catch (error) {
    if (error instanceof CourtListenerError) return { ok: false, message: error.message };
    console.error("importCase failed", error);
    return { ok: false, message: "The import didn't work. Try again, or upload or paste the opinion." };
  }
}

/** Reads the case's opinion and stores its passages. */
export async function readCase(slug: LibrarySlug, id: string): Promise<ActionState> {
  const owner = await requireLawOwner(slug);
  const supabase = await createClient();
  try {
    const r = await indexCase(supabase, owner, id);
    refresh(slug);
    return { ok: true, message: `Read the opinion (${r.passages} passage${r.passages === 1 ? "" : "s"}).${r.warning ? ` ${r.warning}` : ""}` };
  } catch (error) {
    refresh(slug);
    return { ok: false, message: error instanceof ExtractionError ? error.message : READ_FAILED };
  }
}

async function loadOwnedCase(supabase: Db, owner: LawOwner, id: string) {
  const { data } = await ownedBy(supabase.from("case_law").select("id, name, citation, storage_path, summary_status").eq("id", id), owner).maybeSingle();
  return data;
}

export async function updateCaseDetails(slug: LibrarySlug, id: string, details: CaseDetails): Promise<ActionState> {
  const owner = await requireLawOwner(slug);
  const parsed = caseDetails.safeParse(details);
  if (!parsed.success) return invalid(parsed.error);
  const supabase = await createClient();
  const { data, error } = await ownedBy(supabase.from("case_law").update(caseColumns(parsed.data)).eq("id", id), owner).select("id");
  if (error) return duplicateCase(error) ?? { ok: false, message: dbErrorMessage(error, "Couldn't save the case.") };
  if (!data?.length) return { ok: false, message: "That case no longer exists." };
  await refreshCaseSummary(supabase, owner, id);
  refresh(slug);
  return { ok: true, message: "Saved." };
}

/** Drafts the case's summary, holding, rules and topics with AI. It stays a draft until verified. */
export async function briefCase(slug: LibrarySlug, id: string): Promise<ActionState> {
  const owner = await requireLawOwner(slug);
  const supabase = await createClient();
  const c = await loadOwnedCase(supabase, owner, id);
  if (!c) return { ok: false, message: "That case no longer exists." };
  try {
    const { brief } = await draftCaseBrief(owner.agency, owner.user.id, c, await loadOpinionText(supabase, id));
    const { error } = await supabase
      .from("case_law")
      .update({ ...brief, summary_status: "draft", summary_verified_at: null, summary_verified_by: null })
      .eq("id", id);
    if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't save the draft.") };
    await refreshCaseSummary(supabase, owner, id);
    refresh(slug);
    const unverified = brief.rules.filter((r) => !r.quote_verified).length;
    return { ok: true, message: `Drafted the brief.${unverified ? ` ${unverified} quote${unverified === 1 ? " wasn't" : "s weren't"} found in the opinion; check ${unverified === 1 ? "it" : "them"}.` : ""} Review it, then mark it verified.` };
  } catch (error) {
    if (error instanceof LawAnalysisError) return { ok: false, message: error.message };
    return { ok: false, message: aiErrorMessage(error, "Elassan couldn't finish reading the opinion. Try again.") };
  }
}

const briefSchema = z.object({
  summary: z.string().trim().max(6000, "Keep the summary under 6,000 characters."),
  holding: z.string().trim().max(4000, "Keep the holding under 4,000 characters."),
  topics: z.array(z.string()).max(20),
  rules: editedElementsSchema.max(40),
  verified: z.boolean(),
});
export type CaseBriefInput = z.input<typeof briefSchema>;

/** Saves the edited brief. Quotes are checked against the opinion again here. */
export async function saveCaseBrief(slug: LibrarySlug, id: string, input: CaseBriefInput): Promise<ActionState> {
  const owner = await requireLawOwner(slug);
  const parsed = briefSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const b = parsed.data;
  if (b.verified && !b.holding) return { ok: false, fieldErrors: { holding: "A verified case needs its holding." } };
  const supabase = await createClient();
  if (!(await loadOwnedCase(supabase, owner, id))) return { ok: false, message: "That case no longer exists." };
  const { error } = await supabase
    .from("case_law")
    .update({
      summary: b.summary,
      holding: b.holding,
      topics: cleanTopics(b.topics),
      rules: toElements(b.rules, await loadOpinionText(supabase, id), 40),
      summary_status: b.verified ? "verified" : "draft",
      summary_verified_at: b.verified ? new Date().toISOString() : null,
      summary_verified_by: b.verified ? owner.user.id : null,
    })
    .eq("id", id);
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't save the brief.") };
  await refreshCaseSummary(supabase, owner, id);
  if (b.verified) recheckAfter(owner.agencyId);
  refresh(slug);
  return { ok: true, message: b.verified ? "Saved and verified. Trainees can see it now." : "Saved as a draft." };
}

const treatmentSchema = z.object({
  treatment: z.enum(["good_law", "limited", "overruled", "unknown"]),
  note: z.string().trim().max(2000, "Keep the note under 2,000 characters."),
  checkedOn: optionalDate,
});

/** Records whether the case is still good law, as checked by a person. */
export async function setCaseTreatment(slug: LibrarySlug, id: string, input: z.input<typeof treatmentSchema>): Promise<ActionState> {
  const owner = await requireLawOwner(slug);
  const parsed = treatmentSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const t = parsed.data;
  if ((t.treatment === "limited" || t.treatment === "overruled") && !t.note) {
    return { ok: false, fieldErrors: { note: "Say which decision limited or overruled it." } };
  }
  const supabase = await createClient();
  const { data, error } = await ownedBy(
    supabase.from("case_law").update({ treatment: t.treatment, treatment_note: t.note, treatment_checked_on: t.checkedOn }).eq("id", id),
    owner,
  ).select("id, name");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't save that.") };
  await recordAudit({ agencyId: owner.agencyId, actorId: owner.user.id, action: "case.treatment_set", targetType: "case", targetId: id, details: { name: data[0].name, treatment: t.treatment } });
  recheckAfter(owner.agencyId);
  refresh(slug);
  return { ok: true, message: `Saved.${recheckNote()}` };
}

export async function setCaseArchived(slug: LibrarySlug, id: string, archived: boolean): Promise<ActionState> {
  const owner = await requireLawOwner(slug);
  const supabase = await createClient();
  const { data, error } = await ownedBy(
    supabase.from("case_law").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id),
    owner,
  ).select("id");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't save that.") };
  refresh(slug);
  return { ok: true, message: archived ? "Archived. Current training keeps working." : "Restored." };
}

export async function deleteCase(slug: LibrarySlug, id: string): Promise<ActionState> {
  const owner = await requireLawOwner(slug);
  const supabase = await createClient();
  const c = await loadOwnedCase(supabase, owner, id);
  if (!c) return { ok: false, message: "That case no longer exists." };
  const { error } = await supabase.from("case_law").delete().eq("id", id);
  if (error) return { ok: false, message: error.code === "23503" ? (slug === null ? inUse : inUseHere) : dbErrorMessage(error, "Couldn't delete it.") };
  recheckAfter(owner.agencyId);
  if (c.storage_path) await supabase.storage.from(LIBRARY_BUCKET).remove([c.storage_path]);
  await recordAudit({ agencyId: owner.agencyId, actorId: owner.user.id, action: "case.deleted", targetType: "case", targetId: id, details: { name: c.name } });
  refresh(slug);
  return { ok: true, message: "Deleted." };
}
