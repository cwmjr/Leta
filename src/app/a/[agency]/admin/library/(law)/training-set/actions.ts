"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { aiErrorMessage } from "@/lib/ai/gateway";
import { recordAudit } from "@/lib/audit";
import { MAX_ELEMENTS_BATCH, editedDegreesSchema, editedElementsSchema, toDegrees, toElements } from "@/lib/law/analysis";
import { LawAnalysisError, draftElements } from "@/lib/law/analyze";
import { parseCitationList } from "@/lib/law/citations";
import { reaches, type LawPlace } from "@/lib/law/places";
import { suggestTraining, type TrainingSuggestion } from "@/lib/law/suggest";
import type { LawDegree, LawElement } from "@/lib/law/types";
import { mapLimit } from "@/lib/map-limit";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage, invalid } from "@/lib/validation";

const refresh = (slug: string) => revalidatePath(`/a/${slug}`, "layout");
const idList = z.array(z.uuid()).min(1, "Choose at least one.").max(2000);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Rows are written in groups, since a whole title can be hundreds of sections. */
const BATCH = 200;

// ---------------------------------------------------------------------------------------------
// Choosing what to train on
// ---------------------------------------------------------------------------------------------
export async function addStatutes(slug: string, sectionIds: string[]): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const ids = idList.safeParse(sectionIds);
  if (!ids.success) return { ok: false, message: ids.error.issues[0]?.message };
  const supabase = await createClient();
  const { added, error } = await insertStatutes(supabase, agency.id, user.id, ids.data);
  refresh(slug);
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't add those sections.") };
  return { ok: true, message: added ? `Added ${plural(added, "section")} to your training set.` : "Those are already in your training set." };
}

/** Adds every section of a code or ordinance book. */
export async function addWholeSource(slug: string, sourceId: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  if (!z.uuid().safeParse(sourceId).success) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const sections = await fetchAll<{ id: string }>((from, to) => supabase.from("law_sections").select("id").eq("source_id", sourceId).is("removed_at", null).order("id").range(from, to));
  if (!sections.length) return { ok: false, message: "That book has no sections to add yet." };
  const { added, error } = await insertStatutes(supabase, agency.id, user.id, sections.map((s) => s.id));
  refresh(slug);
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't add those sections.") };
  return { ok: true, message: added ? `Added ${plural(added, "section")} to your training set.` : "Those are already in your training set." };
}

type Db = Awaited<ReturnType<typeof createClient>>;

async function insertStatutes(supabase: Db, agencyId: string, userId: string, ids: string[]) {
  let added = 0;
  for (let i = 0; i < ids.length; i += BATCH) {
    const { data, error } = await supabase
      .from("agency_training_statutes")
      .upsert(
        ids.slice(i, i + BATCH).map((id) => ({ agency_id: agencyId, law_section_id: id, selected_by: userId })),
        { onConflict: "agency_id,law_section_id", ignoreDuplicates: true },
      )
      .select("id");
    if (error) return { added, error };
    added += data?.length ?? 0;
  }
  return { added, error: null };
}

export async function addCase(slug: string, caseId: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { error } = await supabase
    .from("agency_training_cases")
    .upsert({ agency_id: agency.id, case_id: caseId, selected_by: user.id }, { onConflict: "agency_id,case_id", ignoreDuplicates: true });
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't add the case.") };
  refresh(slug);
  return { ok: true, message: "Added to your training set." };
}

/** Removing a statute also removes its category links and the elements written for it. */
export async function removeStatutes(slug: string, sectionIds: string[]): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const ids = idList.safeParse(sectionIds);
  if (!ids.success) return { ok: false, message: ids.error.issues[0]?.message };
  const supabase = await createClient();
  let removed = 0;
  let verified = 0;
  for (let i = 0; i < ids.data.length; i += BATCH) {
    const { data, error } = await supabase
      .from("agency_training_statutes")
      .delete()
      .eq("agency_id", agency.id)
      .in("law_section_id", ids.data.slice(i, i + BATCH))
      .select("elements_status");
    if (error) {
      refresh(slug);
      return { ok: false, message: dbErrorMessage(error, "Couldn't remove those sections.") };
    }
    removed += data?.length ?? 0;
    verified += (data ?? []).filter((r) => r.elements_status === "verified").length;
  }
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "training.statutes_removed", details: { count: removed, with_verified_elements: verified } });
  refresh(slug);
  return { ok: true, message: `Removed ${plural(removed, "section")}.` };
}

export async function removeCases(slug: string, caseIds: string[]): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const ids = idList.safeParse(caseIds);
  if (!ids.success) return { ok: false, message: ids.error.issues[0]?.message };
  const supabase = await createClient();
  const { data, error } = await supabase.from("agency_training_cases").delete().eq("agency_id", agency.id).in("case_id", ids.data).select("id");
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't remove those cases.") };
  refresh(slug);
  return { ok: true, message: `Removed ${plural(data?.length ?? 0, "case")}.` };
}

export type CitationState = ActionState & {
  missing?: string[];
  unreadable?: string[];
  /** Section numbers that more than one code uses: the admin picks which is meant. */
  ambiguous?: { number: string; options: { id: string; citation: string; heading: string; source: string }[] }[];
};

type FoundSection = { id: string; number_key: string; citation: string; heading: string; source: { title: string } };

/** Adds sections from a pasted list of citations. */
export async function addByCitation(slug: string, text: string): Promise<CitationState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const parsed = z.string().trim().min(1, "Paste at least one citation.").max(20_000, "That list is too long. Paste it in parts.").safeParse(text);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  const { keys, unreadable } = parseCitationList(parsed.data);
  if (keys.length === 0) return { ok: false, message: "No section numbers found in that list.", unreadable };
  if (keys.length > 500) return { ok: false, message: "That's more than 500 citations. Paste them in parts." };

  const supabase = await createClient();
  const found: FoundSection[] = [];
  for (let i = 0; i < keys.length; i += 100) {
    const { data, error } = await supabase
      .from("law_sections")
      .select("id, agency_id, number_key, citation, heading, source:law_sources!inner(title, level, jurisdiction, county, city, archived_at)")
      .in("number_key", keys.slice(i, i + 100))
      .is("removed_at", null)
      .is("source.archived_at", null)
      .limit(1000);
    if (error) return { ok: false, message: "Couldn't look those up. Try again." };
    for (const row of (data ?? []) as unknown as (FoundSection & { agency_id: string | null; source: { title: string } & LawPlace })[]) {
      if (row.agency_id === agency.id || (row.agency_id === null && reaches(row.source, agency))) found.push(row);
    }
  }

  const one: string[] = [];
  const missing: string[] = [];
  const ambiguous: NonNullable<CitationState["ambiguous"]> = [];
  for (const key of keys) {
    const hits = found.filter((f) => f.number_key === key);
    if (hits.length === 0) missing.push(key);
    else if (hits.length === 1) one.push(hits[0].id);
    else ambiguous.push({ number: key, options: hits.map((h) => ({ id: h.id, citation: h.citation, heading: h.heading, source: h.source.title })) });
  }
  const result: ActionState = one.length ? await addStatutes(slug, one) : { ok: ambiguous.length > 0, message: ambiguous.length ? undefined : "None of those sections are in your library." };
  return { ...result, missing, unreadable, ambiguous };
}

export type SuggestState = ActionState & { suggestions?: TrainingSuggestion[]; searched?: number };

/** AI suggests statutes and cases for what the admin wants to train on. Nothing is added. */
export async function suggestForTraining(slug: string, need: string): Promise<SuggestState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const parsed = z.string().trim().min(5, "Say what you want to train on.").max(1000).safeParse(need);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  try {
    const { suggestions, searched } = await suggestTraining(await createClient(), agency, user.id, parsed.data);
    return { ok: true, suggestions, searched };
  } catch (error) {
    return { ok: false, message: aiErrorMessage(error, "That didn't finish. Try again.") };
  }
}

/** Sets which categories the chosen statutes or cases belong to, replacing what they had. */
export async function setTrainingCategories(slug: string, kind: "statute" | "case", itemIds: string[], categoryIds: string[]): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const items = idList.safeParse(itemIds);
  const categories = z.array(z.uuid()).max(200).safeParse(categoryIds);
  if (!items.success || !categories.success) return { ok: false, message: "Reload the page and try again." };
  const table = kind === "statute" ? "category_law_sections" : "category_cases";
  const column = kind === "statute" ? "law_section_id" : "case_id";
  const supabase = await createClient();

  // Add the new links first, then drop the others, so a failure part-way never loses a link.
  const links = items.data.flatMap((id) => categories.data.map((c) => ({ agency_id: agency.id, category_id: c, [column]: id })));
  for (let i = 0; i < links.length; i += BATCH) {
    const { error } = await supabase.from(table).upsert(links.slice(i, i + BATCH), { onConflict: `agency_id,category_id,${column}`, ignoreDuplicates: true });
    if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't save the categories.") };
  }
  for (let i = 0; i < items.data.length; i += BATCH) {
    let query = supabase.from(table).delete().eq("agency_id", agency.id).in(column, items.data.slice(i, i + BATCH));
    if (categories.data.length) query = query.not("category_id", "in", `(${categories.data.join(",")})`);
    const { error } = await query;
    if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't save the categories.") };
  }
  refresh(slug);
  return { ok: true, message: "Categories saved." };
}

// ---------------------------------------------------------------------------------------------
// Elements
// ---------------------------------------------------------------------------------------------
type ElementsRow = {
  id: string;
  law_section_id: string;
  elements_status: string;
  section: { citation: string; heading: string; path: string[]; body: string; body_hash: string };
};

async function loadForElements(agencyId: string, sectionIds: string[]): Promise<ElementsRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("agency_training_statutes")
    .select("id, law_section_id, elements_status, section:law_sections!inner(citation, heading, path, body, body_hash)")
    .eq("agency_id", agencyId)
    .in("law_section_id", sectionIds);
  return (data ?? []) as unknown as ElementsRow[];
}

/**
 * Drafts elements with AI for up to 25 statutes at once. Verified elements are left alone unless
 * the admin asks to replace them.
 */
export async function draftElementsWithAi(slug: string, sectionIds: string[], replaceVerified = false): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const ids = z.array(z.uuid()).min(1, "Choose at least one statute.").max(MAX_ELEMENTS_BATCH, `Choose up to ${MAX_ELEMENTS_BATCH} statutes at a time.`).safeParse(sectionIds);
  if (!ids.success) return { ok: false, message: ids.error.issues[0]?.message };
  const rows = (await loadForElements(agency.id, ids.data)).filter((r) => replaceVerified || r.elements_status !== "verified");
  if (rows.length === 0) return { ok: false, message: "Those statutes already have verified elements." };

  const supabase = await createClient();
  let unfound = 0;
  let empty = 0;
  const problems: string[] = [];
  const results = await mapLimit(rows, 5, async (row) => {
    try {
      const draft = await draftElements(agency, user.id, row.section);
      unfound += [...draft.elements, ...draft.degrees].filter((e) => !e.quote_verified).length;
      if (draft.elements.length + draft.degrees.length === 0) empty++;
      const { error } = await supabase
        .from("agency_training_statutes")
        .update({
          elements: draft.elements,
          degrees: draft.degrees,
          elements_status: "draft",
          elements_origin: "ai",
          elements_body_hash: row.section.body_hash,
          elements_verified_at: null,
          elements_verified_by: null,
        })
        .eq("id", row.id);
      if (error) throw new LawAnalysisError(`Couldn't save the draft for ${row.section.citation}.`);
      return true;
    } catch (error) {
      problems.push(error instanceof LawAnalysisError ? error.message : aiErrorMessage(error, `Elassan couldn't finish ${row.section.citation}.`));
      return false;
    }
  });
  refresh(slug);
  const done = results.filter(Boolean).length;
  const reasons = [...new Set(problems)].slice(0, 3).join(" ");
  if (done === 0) return { ok: false, message: reasons || "Elassan couldn't finish. Try again." };
  return {
    ok: true,
    message: [
      `Drafted elements for ${plural(done, "statute")}. Review each one before trainees see it.`,
      empty ? `${plural(empty, "section")} had nothing to break down, usually because ${empty === 1 ? "it only defines" : "they only define"} terms.` : "",
      unfound ? `${plural(unfound, "quote")} couldn't be found in the text and ${unfound === 1 ? "is" : "are"} marked.` : "",
      reasons,
    ]
      .filter(Boolean)
      .join(" "),
  };
}

/** Starts from elements another agency verified for the same shared section and the same text. */
export async function copySharedElements(slug: string, sectionId: string): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const [row] = await loadForElements(agency.id, [sectionId]);
  if (!row) return { ok: false, message: "That statute isn't in your training set." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("verified_elements_elsewhere", { p_agency_id: agency.id, p_law_section_id: sectionId });
  const shared = (data as { elements: LawElement[]; degrees: LawDegree[] }[] | null)?.[0];
  if (error || !shared) return { ok: false, message: "Those elements aren't available any more." };
  const { error: saveError } = await supabase
    .from("agency_training_statutes")
    .update({
      // Cleaned and checked again, since another agency wrote them.
      elements: toElements(shared.elements, row.section.body),
      degrees: toDegrees(shared.degrees, row.section.body),
      elements_status: "draft",
      elements_origin: "shared",
      elements_body_hash: row.section.body_hash,
      elements_verified_at: null,
      elements_verified_by: null,
    })
    .eq("id", row.id);
  if (saveError) return { ok: false, message: dbErrorMessage(saveError, "Couldn't copy the elements.") };
  refresh(slug);
  return { ok: true, message: "Copied as a draft. Review it, then mark it verified." };
}

const elementsInput = z.object({
  elements: editedElementsSchema,
  degrees: editedDegreesSchema,
  note: z.string().trim().max(4000, "Keep the note under 4,000 characters."),
  verified: z.boolean(),
});
export type ElementsInput = z.input<typeof elementsInput>;

/** Saves the edited elements, checking every quote against the statute again. */
export async function saveElements(slug: string, sectionId: string, input: ElementsInput): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const parsed = elementsInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: invalid(parsed.error).message ?? parsed.error.issues[0]?.message };
  const { elements, degrees, note, verified } = parsed.data;
  const [row] = await loadForElements(agency.id, [sectionId]);
  if (!row) return { ok: false, message: "That statute isn't in your training set." };
  // Verified with nothing listed means an admin decided the section needs no elements, for example
  // because it only defines terms.
  const empty = elements.length + degrees.length === 0;
  const blank = empty && !verified;

  const supabase = await createClient();
  const { data: current } = await supabase.from("agency_training_statutes").select("elements_origin").eq("id", row.id).maybeSingle();
  const { error } = await supabase
    .from("agency_training_statutes")
    .update({
      note,
      elements: toElements(elements, row.section.body),
      degrees: toDegrees(degrees, row.section.body),
      elements_status: verified ? "verified" : empty ? "none" : "draft",
      elements_origin: blank ? null : (current?.elements_origin ?? "manual"),
      elements_body_hash: blank ? null : row.section.body_hash,
      elements_verified_at: verified ? new Date().toISOString() : null,
      elements_verified_by: verified ? user.id : null,
    })
    .eq("id", row.id);
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't save the elements.") };
  refresh(slug);
  return { ok: true, message: !verified ? "Saved." : empty ? "Marked as needing no elements." : "Saved and verified. Trainees can see them now." };
}
