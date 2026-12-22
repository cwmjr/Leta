"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { MAX_TITLE, MAX_VERSION, titleFromFileName } from "@/lib/library/document-details";
import { findingsNote, removeDocumentFindings } from "@/lib/library/document-findings";
import { DOCUMENT_MIME_TYPES, LIBRARY_BUCKET, MAX_UPLOAD_BYTES, documentPath } from "@/lib/library/storage";
import { ExtractionError, READ_FAILED } from "@/lib/ingest/extract";
import { indexDocument, searchDocuments, type SearchHit } from "@/lib/ingest/ingest";
import { recheckAfter, recheckNote } from "@/lib/compliance/recheck";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage, emptyToNull, invalid } from "@/lib/validation";

const schema = z.object({
  id: z.uuid(),
  docType: z.enum(["report_manual", "policy", "procedure", "other"]),
  fileName: z.string().min(1).max(255),
  mimeType: z.enum(DOCUMENT_MIME_TYPES, "Upload a PDF, Word (.docx) or plain-text file."),
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES, "Files can be up to 50 MB."),
});

export type DocumentInput = z.input<typeof schema>;

/**
 * Records a document the browser has already uploaded to storage. The storage path is rebuilt
 * here from the agency and document ids, so the browser can't point the row at another folder.
 */
export async function recordDocument(slug: string, input: DocumentInput): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const parsed = schema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const d = parsed.data;
  // Until it's read, when the document's own title takes its place.
  const title = titleFromFileName(d.fileName);
  const storagePath = documentPath(agency.id, d.id, d.fileName);

  const supabase = await createClient();
  const { data: objects } = await supabase.storage
    .from(LIBRARY_BUCKET)
    .list(`${agency.id}/standards/${d.id}`, { limit: 5 });
  if (!objects?.some((o) => `${agency.id}/standards/${d.id}/${o.name}` === storagePath)) {
    return { ok: false, message: "The upload didn't finish. Try again." };
  }

  const { error } = await supabase.from("standards_documents").insert({
    id: d.id,
    agency_id: agency.id,
    title,
    doc_type: d.docType,
    storage_path: storagePath,
    file_name: d.fileName,
    mime_type: d.mimeType,
    size_bytes: d.sizeBytes,
    uploaded_by: user.id,
  });
  if (error) {
    await supabase.storage.from(LIBRARY_BUCKET).remove([storagePath]);
    return { ok: false, message: dbErrorMessage(error, "Couldn't save the document.") };
  }
  revalidatePath(`/a/${slug}`, "layout");
  return { ok: true, message: `Uploaded "${title}".` };
}

/** Reads the document's text, splits it into sections and indexes them for search. */
export async function indexDocumentNow(slug: string, id: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  try {
    const result = await indexDocument(supabase, agency, user.id, id);
    revalidatePath(`/a/${slug}`, "layout");
    const sections = `${result.chunks} section${result.chunks === 1 ? "" : "s"}`;
    return {
      ok: true,
      message: result.embedded
        ? `Indexed ${sections}.`
        : result.warning
          ? `Indexed ${sections}. ${result.warning}`
          : `Indexed ${sections} for keyword search. Search by meaning starts working once AI is connected.`,
    };
  } catch (error) {
    revalidatePath(`/a/${slug}`, "layout");
    return { ok: false, message: error instanceof ExtractionError ? error.message : READ_FAILED };
  }
}

const detailsSchema = z.object({
  title: z.string().trim().min(1, "Give the document a title.").max(MAX_TITLE),
  versionLabel: z.string().trim().max(MAX_VERSION, `Keep the version to ${MAX_VERSION} characters.`),
  effectiveOn: z.iso.date("Enter a full date.").nullable(),
  revisedOn: z.iso.date("Enter a full date.").nullable(),
});

/** Saves an admin's corrections to what was read from a document. */
export async function updateDocument(slug: string, id: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const parsed = detailsSchema.safeParse({
    title: formData.get("title") ?? "",
    versionLabel: formData.get("versionLabel") ?? "",
    effectiveOn: emptyToNull(formData.get("effectiveOn")),
    revisedOn: emptyToNull(formData.get("revisedOn")),
  });
  if (!parsed.success) return invalid(parsed.error);
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("standards_documents")
    .update({ title: d.title, version_label: d.versionLabel, effective_on: d.effectiveOn, revised_on: d.revisedOn })
    .eq("id", id)
    .eq("agency_id", agency.id)
    .select("id");
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't save the details.") };
  if (!data?.length) return { ok: false, message: "That document no longer exists." };
  revalidatePath(`/a/${slug}`, "layout");
  return { ok: true, message: "Details saved." };
}

const searchSchema = z.string().trim().min(2, "Type at least two characters.").max(500);

export type SearchState = ActionState & { hits?: SearchHit[]; semantic?: boolean };

/** Searches the agency's indexed documents, so admins can check what the AI will find. */
export async function searchLibrary(slug: string, query: string): Promise<SearchState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const parsed = searchSchema.safeParse(query);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  try {
    const { hits, semantic } = await searchDocuments(supabase, agency, user.id, parsed.data, { count: 6 });
    return { ok: true, hits, semantic };
  } catch (error) {
    console.error("searchLibrary failed", error);
    return { ok: false, message: "Search didn't work. Try again." };
  }
}

/** Deletes a document along with what AI added to the library from it, except what's in use elsewhere. */
export async function deleteDocument(slug: string, id: string): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { data: doc } = await supabase
    .from("standards_documents")
    .select("storage_path")
    .eq("id", id)
    .eq("agency_id", agency.id)
    .maybeSingle();
  if (!doc) return { ok: false, message: "That document no longer exists." };

  // First, while the document still says what came from it. If this fails the document stays, to try again.
  let note: string;
  try {
    note = findingsNote(await removeDocumentFindings(supabase, agency.id, id));
  } catch (error) {
    console.error("removeDocumentFindings failed", error);
    revalidatePath(`/a/${slug}`, "layout");
    return { ok: false, message: "Couldn't remove everything found in this document, so it's still here. Try again." };
  }

  const { error } = await supabase.from("standards_documents").delete().eq("id", id).eq("agency_id", agency.id);
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't delete the document.") };
  recheckAfter(agency.id);
  await supabase.storage.from(LIBRARY_BUCKET).remove([doc.storage_path]);
  revalidatePath(`/a/${slug}`, "layout");
  return { ok: true, message: `Document deleted.${note && ` ${note}`}${recheckNote()}` };
}
