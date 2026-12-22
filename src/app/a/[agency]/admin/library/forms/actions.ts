"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { layoutSchema, type LayoutInput } from "@/lib/forms/schema";
import { fieldsFromDetection } from "@/lib/forms/detected";
import { DETECTION_TOKENS_PER_PAGE, detectPage } from "@/lib/forms/detect-fields";
import { mapLimit } from "@/lib/map-limit";
import { AiNotConfiguredError, aiErrorMessage, isAiConfigured } from "@/lib/ai/gateway";
import { finishJob, startJob } from "@/lib/ai/jobs";
import { MODELS, estimateCostUsd } from "@/lib/ai/models";
import { assertWithinBudget } from "@/lib/ai/usage";
import { recheckAfter, recheckNote } from "@/lib/compliance/recheck";
import { LIBRARY_BUCKET, formUploadFolder, isInFolder } from "@/lib/library/storage";
import type { FormPage } from "@/lib/library/types";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage, invalid } from "@/lib/validation";

const formsPath = (slug: string) => `/a/${slug}/admin/library/forms`;

// ---------------------------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------------------------
const formSchema = z.object({
  name: z.string().trim().min(1, "Name the form.").max(120),
  code: z.string().trim().max(24),
  description: z.string().trim().max(2000),
  policyDocumentId: z.uuid().nullable(),
});

const readForm = (formData: FormData) =>
  formSchema.safeParse({
    name: formData.get("name"),
    code: formData.get("code") ?? "",
    description: formData.get("description") ?? "",
    policyDocumentId: formData.get("policyDocumentId") || null,
  });

export async function createForm(slug: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const parsed = readForm(formData);
  if (!parsed.success) return invalid(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("department_forms")
    .insert({
      agency_id: agency.id,
      name: parsed.data.name,
      code: parsed.data.code,
      description: parsed.data.description,
      policy_document_id: parsed.data.policyDocumentId,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !data) {
    return { ok: false, message: error?.code === "23505" ? "A form with that name already exists." : dbErrorMessage(error, "Couldn't create the form.") };
  }
  revalidatePath(formsPath(slug));
  redirect(`${formsPath(slug)}/${data.id}`);
}

export async function updateForm(slug: string, formId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const parsed = readForm(formData);
  if (!parsed.success) return invalid(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase
    .from("department_forms")
    .update({
      name: parsed.data.name,
      code: parsed.data.code,
      description: parsed.data.description,
      policy_document_id: parsed.data.policyDocumentId,
    })
    .eq("id", formId)
    .eq("agency_id", agency.id);
  if (error) {
    return { ok: false, message: error.code === "23505" ? "A form with that name already exists." : dbErrorMessage(error, "Couldn't save the form.") };
  }
  revalidatePath(formsPath(slug), "layout");
  return { ok: true, message: "Saved." };
}

export async function setFormArchived(slug: string, formId: string, archived: boolean): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { error } = await supabase
    .from("department_forms")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", formId)
    .eq("agency_id", agency.id);
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't update the form.") };
  revalidatePath(formsPath(slug), "layout");
  return { ok: true, message: archived ? "Form archived. Existing scenarios keep it." : "Form restored." };
}

// ---------------------------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------------------------
const newVersionSchema = z.object({
  uploadId: z.uuid(),
  sourceFileName: z.string().min(1).max(255),
  sourceKind: z.enum(["pdf", "image"]),
  sourceExt: z.enum(["pdf", "png", "jpg"]),
  pages: z
    .array(z.object({ width: z.number().int().positive().max(20000), height: z.number().int().positive().max(20000), ext: z.enum(["png", "jpg"]) }))
    .min(1)
    .max(50),
  renderDpi: z.number().int().min(72).max(300),
  fields: layoutSchema,
});
export type NewVersionInput = z.input<typeof newVersionSchema>;

/** Storage paths for one upload; rebuilt on the server so the browser can't choose them. */
function uploadPaths(agencyId: string, formId: string, input: z.infer<typeof newVersionSchema>) {
  const folder = formUploadFolder(agencyId, formId, input.uploadId);
  const sourcePath = `${folder}/source.${input.sourceExt}`;
  const pages = input.pages.map((p, i) => ({
    path: input.sourceKind === "image" ? sourcePath : `${folder}/page-${i + 1}.${p.ext}`,
    width: p.width,
    height: p.height,
  }));
  return { folder, sourcePath, pages };
}

/** Records a layout the browser has uploaded and rendered, as a new draft version. */
export async function createFormVersion(
  slug: string,
  formId: string,
  input: NewVersionInput,
): Promise<ActionState & { versionId?: string }> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const parsed = newVersionSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const { folder, sourcePath, pages } = uploadPaths(agency.id, formId, parsed.data);
  const supabase = await createClient();

  const { data: objects } = await supabase.storage.from(LIBRARY_BUCKET).list(folder, { limit: 100 });
  const uploaded = new Set((objects ?? []).map((o) => `${folder}/${o.name}`));
  if (!uploaded.has(sourcePath) || pages.some((p) => !uploaded.has(p.path))) {
    return { ok: false, message: "Some page images didn't finish uploading. Try again." };
  }

  const { data: form } = await supabase
    .from("department_forms")
    .select("id")
    .eq("id", formId)
    .eq("agency_id", agency.id)
    .maybeSingle();
  if (!form) return { ok: false, message: "That form no longer exists." };

  const { data: last } = await supabase
    .from("form_versions")
    .select("version_no")
    .eq("form_id", formId)
    .order("version_no", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: version, error } = await supabase
    .from("form_versions")
    .insert({
      agency_id: agency.id,
      form_id: formId,
      version_no: (last?.version_no ?? 0) + 1,
      source_path: sourcePath,
      source_kind: parsed.data.sourceKind,
      source_file_name: parsed.data.sourceFileName,
      pages,
      render_dpi: parsed.data.renderDpi,
      layout_source: parsed.data.fields.length > 0 ? "acroform" : "manual",
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !version) {
    return {
      ok: false,
      message: error?.code === "23505" ? "This form already has a draft. Finish or discard it first." : dbErrorMessage(error, "Couldn't save the new layout."),
    };
  }

  if (parsed.data.fields.length > 0) {
    const { error: fieldsError } = await supabase.rpc("save_form_fields", {
      p_version_id: version.id,
      p_fields: parsed.data.fields,
    });
    if (fieldsError) {
      return { ok: true, versionId: version.id, message: "Layout uploaded, but the imported fields couldn't be saved. Add them in the editor." };
    }
  }
  revalidatePath(`${formsPath(slug)}/${formId}`);
  return {
    ok: true,
    versionId: version.id,
    message:
      parsed.data.fields.length > 0
        ? `Uploaded. Imported ${parsed.data.fields.length} fillable field${parsed.data.fields.length === 1 ? "" : "s"} from the PDF.`
        : "Uploaded. Draw the fields on the page.",
  };
}

/** Saves the editor's fields over a draft. */
export async function saveLayout(slug: string, formId: string, versionId: string, fields: LayoutInput): Promise<ActionState> {
  await requireMembership(slug, ["admin"]);
  const parsed = layoutSchema.safeParse(fields);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Some fields aren't valid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_form_fields", { p_version_id: versionId, p_fields: parsed.data });
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't save the layout.") };
  revalidatePath(`${formsPath(slug)}/${formId}`, "layout");
  return { ok: true, message: `Saved ${parsed.data.length} field${parsed.data.length === 1 ? "" : "s"}.` };
}

/**
 * Reads each page image of a draft with the vision model and saves the cells it finds as the
 * draft's fields, replacing any saved fields. The admin then checks every box in the editor.
 */
export async function detectFieldsWithAi(slug: string, formId: string, versionId: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { data: version } = await supabase
    .from("form_versions")
    .select("id, pages")
    .eq("id", versionId)
    .eq("form_id", formId)
    .eq("agency_id", agency.id)
    .eq("status", "draft")
    .maybeSingle();
  if (!version) return { ok: false, message: "Fields can only be found on a draft layout." };
  const pages = version.pages as FormPage[];
  const folder = `${agency.id}/forms/${formId}`;
  if (pages.some((p) => !isInFolder(p.path, folder))) return { ok: false, message: "This draft's pages aren't where they should be." };

  let jobId: string | null = null;
  let cost = 0;
  try {
    if (!isAiConfigured()) throw new AiNotConfiguredError();
    const estimate = estimateCostUsd(MODELS.formVision, {
      inputTokens: DETECTION_TOKENS_PER_PAGE.inputTokens * pages.length,
      outputTokens: DETECTION_TOKENS_PER_PAGE.outputTokens * pages.length,
    });
    await assertWithinBudget(agency, estimate);
    jobId = await startJob(supabase, {
      agencyId: agency.id,
      userId: user.id,
      kind: "form_field_detection",
      model: MODELS.formVision,
      input: { form_id: formId, version_id: versionId, pages: pages.length },
    });
    const id = jobId;

    const detected = await mapLimit(pages, 4, async (p, i) => {
      const { data: file, error } = await supabase.storage.from(LIBRARY_BUCKET).download(p.path);
      if (error || !file) throw new Error(`Couldn't read page ${i + 1}: ${error?.message ?? "missing"}`);
      const result = await detectPage({
        image: new Uint8Array(await file.arrayBuffer()),
        page: i + 1,
        pageCount: pages.length,
        agencyId: agency.id,
        userId: user.id,
        jobId: id,
      });
      cost += result.costUsd;
      return result.detected;
    });

    const fields = fieldsFromDetection(detected);
    const parsed = layoutSchema.safeParse(fields);
    if (!parsed.success) throw new Error(`Detected layout failed validation: ${parsed.error.issues[0]?.message}`);
    const { error: saveError } = await supabase.rpc("save_form_fields", { p_version_id: versionId, p_fields: parsed.data });
    if (saveError) throw new Error(`Couldn't save detected fields: ${saveError.message}`);
    await supabase.from("form_versions").update({ layout_source: "ai_detected" }).eq("id", versionId);

    await finishJob(supabase, id, { ok: true, costUsd: cost, summary: { fields: fields.length, pages: pages.length } });
    revalidatePath(`${formsPath(slug)}/${formId}`, "layout");
    return {
      ok: true,
      message:
        fields.length === 0
          ? "No cells to fill in were found. Draw them yourself."
          : `Found ${fields.length} field${fields.length === 1 ? "" : "s"}. Check every box and type before you publish.`,
    };
  } catch (error) {
    if (jobId) await finishJob(supabase, jobId, { ok: false, costUsd: cost, error: error instanceof Error ? error.message : String(error) });
    return { ok: false, message: aiErrorMessage(error, "Elassan couldn't read this form. Try again, or draw the fields yourself.") };
  }
}

export async function publishVersion(slug: string, formId: string, versionId: string): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { error } = await supabase.rpc("publish_form_version", { p_version_id: versionId });
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't publish this version.") };
  recheckAfter(agency.id);
  revalidatePath(formsPath(slug), "layout");
  return { ok: true, message: `Published. Trainees now see this version.${recheckNote()}` };
}

/** Copies the published version into a new draft (or returns the existing draft) and opens it. */
export async function editPublished(slug: string, formId: string): Promise<ActionState> {
  await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_form_draft", { p_form_id: formId });
  if (error || !data) return { ok: false, message: dbErrorMessage(error, "Couldn't start a new draft.") };
  revalidatePath(`${formsPath(slug)}/${formId}`);
  redirect(`${formsPath(slug)}/${formId}/versions/${data}`);
}

export async function discardDraft(slug: string, formId: string, versionId: string): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { data: draft } = await supabase
    .from("form_versions")
    .select("source_path, pages")
    .eq("id", versionId)
    .eq("agency_id", agency.id)
    .eq("status", "draft")
    .maybeSingle();
  if (!draft) return { ok: false, message: "That draft no longer exists." };

  const { error } = await supabase.from("form_versions").delete().eq("id", versionId).eq("status", "draft");
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't discard the draft.") };

  // Remove the draft's own files, unless another version (it was copied from) still uses them.
  const paths = [draft.source_path, ...(draft.pages as { path: string }[]).map((p) => p.path)];
  const { count } = await supabase
    .from("form_versions")
    .select("id", { count: "exact", head: true })
    .eq("source_path", draft.source_path);
  if (!count) await supabase.storage.from(LIBRARY_BUCKET).remove([...new Set(paths)]);

  revalidatePath(`${formsPath(slug)}/${formId}`);
  return { ok: true, message: "Draft discarded." };
}
