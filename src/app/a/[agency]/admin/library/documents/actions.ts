"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { DOCUMENT_MIME_TYPES, LIBRARY_BUCKET, MAX_UPLOAD_BYTES, documentPath } from "@/lib/library/storage";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage, invalid } from "@/lib/validation";

const schema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1, "Give the document a title.").max(200),
  docType: z.enum(["report_manual", "policy", "procedure", "other"]),
  versionLabel: z.string().trim().max(60),
  effectiveOn: z.iso.date().nullable(),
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
    title: d.title,
    doc_type: d.docType,
    storage_path: storagePath,
    file_name: d.fileName,
    mime_type: d.mimeType,
    size_bytes: d.sizeBytes,
    version_label: d.versionLabel,
    effective_on: d.effectiveOn,
    uploaded_by: user.id,
  });
  if (error) {
    await supabase.storage.from(LIBRARY_BUCKET).remove([storagePath]);
    return { ok: false, message: dbErrorMessage(error, "Couldn't save the document.") };
  }
  revalidatePath(`/a/${slug}/admin/library/documents`);
  return { ok: true, message: `Uploaded "${d.title}".` };
}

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

  const { error } = await supabase.from("standards_documents").delete().eq("id", id).eq("agency_id", agency.id);
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't delete the document.") };
  await supabase.storage.from(LIBRARY_BUCKET).remove([doc.storage_path]);
  revalidatePath(`/a/${slug}/admin/library/documents`);
  return { ok: true, message: "Document deleted." };
}
