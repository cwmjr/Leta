"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage, invalid } from "@/lib/validation";

const schema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,23}$/, "Use a short code like DV-01 (letters, digits, . _ -)."),
  title: z.string().trim().min(1, "Describe the objective.").max(200),
  description: z.string().trim().max(4000),
  kind: z.enum(["report_writing", "form", "procedure", "statute", "case_law", "policy"]),
  categoryId: z.uuid().nullable(),
});

const read = (formData: FormData) =>
  schema.safeParse({
    code: formData.get("code"),
    title: formData.get("title"),
    description: formData.get("description") ?? "",
    kind: formData.get("kind"),
    categoryId: formData.get("categoryId") || null,
  });

const path = (slug: string) => `/a/${slug}/admin/library/objectives`;

export async function createObjective(slug: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const parsed = read(formData);
  if (!parsed.success) return invalid(parsed.error);
  const { code, title, description, kind, categoryId } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase
    .from("objectives")
    .insert({ agency_id: agency.id, code, title, description, kind, category_id: categoryId });
  if (error) {
    return { ok: false, message: error.code === "23505" ? `The code ${code} is already used.` : dbErrorMessage(error, "Couldn't add the objective.") };
  }
  revalidatePath(path(slug));
  return { ok: true, message: `Added ${code}.` };
}

export async function updateObjective(
  slug: string,
  id: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const parsed = read(formData);
  if (!parsed.success) return invalid(parsed.error);
  const { code, title, description, kind, categoryId } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase
    .from("objectives")
    .update({ code, title, description, kind, category_id: categoryId })
    .eq("id", id)
    .eq("agency_id", agency.id);
  if (error) {
    return { ok: false, message: error.code === "23505" ? `The code ${code} is already used.` : dbErrorMessage(error, "Couldn't save the objective.") };
  }
  revalidatePath(path(slug));
  return { ok: true, message: "Saved." };
}

export async function deleteObjective(slug: string, id: string): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { error } = await supabase.from("objectives").delete().eq("id", id).eq("agency_id", agency.id);
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't delete the objective.") };
  revalidatePath(path(slug));
  return { ok: true, message: "Objective deleted." };
}
