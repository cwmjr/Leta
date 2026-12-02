"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { toFieldKey } from "@/lib/forms/field-key";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage, invalid } from "@/lib/validation";

const categorySchema = z.object({
  name: z.string().trim().min(1, "Name the category.").max(80),
  description: z.string().trim().max(2000),
});

const tagSchema = z.object({
  label: z.string().trim().min(1, "Name the event.").max(80),
  key: z
    .string()
    .trim()
    .max(40)
    .regex(/^([a-z0-9]+(_[a-z0-9]+)*)?$/, "Use lowercase letters, digits and underscores."),
  description: z.string().trim().max(1000),
});

const path = (slug: string) => `/a/${slug}/admin/library/categories`;

export async function createCategory(slug: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const parsed = categorySchema.safeParse({ name: formData.get("name"), description: formData.get("description") ?? "" });
  if (!parsed.success) return invalid(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.from("categories").insert({ agency_id: agency.id, ...parsed.data });
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't add the category.") };
  revalidatePath(path(slug));
  return { ok: true, message: `Added "${parsed.data.name}".` };
}

export async function updateCategory(
  slug: string,
  id: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const parsed = categorySchema.safeParse({ name: formData.get("name"), description: formData.get("description") ?? "" });
  if (!parsed.success) return invalid(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.from("categories").update(parsed.data).eq("id", id).eq("agency_id", agency.id);
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't save the category.") };
  revalidatePath(path(slug));
  return { ok: true, message: "Saved." };
}

export async function deleteCategory(slug: string, id: string): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { error } = await supabase.from("categories").delete().eq("id", id).eq("agency_id", agency.id);
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't delete the category.") };
  revalidatePath(path(slug));
  return { ok: true, message: "Category deleted." };
}

export async function createEventTag(slug: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const parsed = tagSchema.safeParse({
    label: formData.get("label"),
    key: formData.get("key") ?? "",
    description: formData.get("description") ?? "",
  });
  if (!parsed.success) return invalid(parsed.error);
  const key = (parsed.data.key || toFieldKey(parsed.data.label)).slice(0, 40).replace(/_+$/, "");
  const supabase = await createClient();
  const { error } = await supabase
    .from("event_tags")
    .insert({ agency_id: agency.id, key, label: parsed.data.label, description: parsed.data.description });
  if (error) {
    return {
      ok: false,
      message: error.code === "23505" ? `An event with the key "${key}" already exists.` : dbErrorMessage(error, "Couldn't add the event."),
    };
  }
  revalidatePath(path(slug));
  return { ok: true, message: `Added "${parsed.data.label}".` };
}

export async function deleteEventTag(slug: string, id: string): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { error } = await supabase.from("event_tags").delete().eq("id", id).eq("agency_id", agency.id);
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't delete the event.") };
  revalidatePath(path(slug));
  return { ok: true, message: "Event deleted." };
}
