"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { recheckAfter, recheckNote } from "@/lib/compliance/recheck";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage, invalid } from "@/lib/validation";

const path = (slug: string) => `/a/${slug}/admin/library/procedures`;

const detailsSchema = z.object({
  title: z.string().trim().min(1, "Name the procedure.").max(200),
  description: z.string().trim().max(4000),
  categoryId: z.uuid().nullable(),
  sourceDocumentId: z.uuid().nullable(),
});

export async function createProcedure(slug: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const parsed = detailsSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description") ?? "",
    categoryId: formData.get("categoryId") || null,
    sourceDocumentId: formData.get("sourceDocumentId") || null,
  });
  if (!parsed.success) return invalid(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("procedures")
    .insert({
      agency_id: agency.id,
      title: parsed.data.title,
      description: parsed.data.description,
      category_id: parsed.data.categoryId,
      source_document_id: parsed.data.sourceDocumentId,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !data) {
    return { ok: false, message: error?.code === "23505" ? "A procedure with that title already exists." : dbErrorMessage(error, "Couldn't create the procedure.") };
  }
  revalidatePath(path(slug));
  redirect(`${path(slug)}/${data.id}`);
}

const procedureSchema = detailsSchema.extend({
  steps: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        text: z.string().trim().min(1, "Every step needs text.").max(1000),
        required: z.boolean(),
        note: z.string().trim().max(2000),
      }),
    )
    .max(200),
  flowchart: z.string().max(20000),
});
export type ProcedureInput = z.input<typeof procedureSchema>;

export async function saveProcedure(slug: string, id: string, input: ProcedureInput): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const parsed = procedureSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Some details aren't valid." };
  const p = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase
    .from("procedures")
    .update({
      title: p.title,
      description: p.description,
      category_id: p.categoryId,
      source_document_id: p.sourceDocumentId,
      steps: p.steps,
      flowchart: p.flowchart,
    })
    .eq("id", id)
    .eq("agency_id", agency.id);
  if (error) {
    return { ok: false, message: error.code === "23505" ? "A procedure with that title already exists." : dbErrorMessage(error, "Couldn't save the procedure.") };
  }
  recheckAfter(agency.id);
  revalidatePath(path(slug), "layout");
  return { ok: true, message: `Procedure saved.${recheckNote()}` };
}

export async function deleteProcedure(slug: string, id: string): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { error } = await supabase.from("procedures").delete().eq("id", id).eq("agency_id", agency.id);
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't delete the procedure.") };
  recheckAfter(agency.id);
  revalidatePath(path(slug));
  redirect(path(slug));
}
