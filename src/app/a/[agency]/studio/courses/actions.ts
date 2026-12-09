"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { partKey } from "@/lib/learn/courses";
import { isUuid } from "@/lib/learn/store";
import { createClient } from "@/lib/supabase/server";
import { requirePublisher } from "@/lib/tenant/guards";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage, invalid } from "@/lib/validation";

const RELOAD: ActionState = { ok: false, message: "Reload the page and try again." };
const DUPLICATE = "A course with that name already exists.";

/** Courses show up in assignments, on trainees' lists and on Home. */
const refresh = (slug: string) => revalidatePath(`/a/${slug}`, "layout");

const details = z.object({
  title: z.string().trim().min(1, "Name the course.").max(160, "Keep the name under 160 characters."),
  description: z.string().trim().max(2000, "Keep the description under 2,000 characters."),
});
const courseInput = details.extend({
  parts: z.array(z.object({ kind: z.enum(["module", "lesson"]), id: z.uuid() })).max(200, "A course can hold up to 200 modules and lessons."),
});
export type CourseInput = z.input<typeof courseInput>;

async function save(agencyId: string, id: string | null, { title, description, parts }: z.output<typeof courseInput>) {
  const once = [...new Map(parts.map((p) => [partKey(p), p])).values()];
  const supabase = await createClient();
  return supabase.rpc("save_course", {
    p_course_id: id,
    p_agency_id: agencyId,
    p_title: title,
    p_description: description,
    p_items: once.map((p, sort_order) => (p.kind === "module" ? { module_id: p.id, sort_order } : { lesson_id: p.id, sort_order })),
  });
}

const saveError = (error: { code?: string; message?: string }, fallback: string) =>
  error.code === "23505" ? DUPLICATE : error.code === "23503" ? "A module or lesson in it was deleted. Reload the page and try again." : error.code === "P0002" ? RELOAD.message! : dbErrorMessage(error, fallback);

export async function createCourse(slug: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { agency, user } = await requirePublisher(slug);
  const parsed = courseInput.safeParse({ title: formData.get("title") ?? "", description: formData.get("description") ?? "", parts: [] });
  if (!parsed.success) return invalid(parsed.error);
  const { data, error } = await save(agency.id, null, parsed.data);
  if (error || !data) return { ok: false, message: error ? saveError(error, "Couldn't create the course.") : "Couldn't create the course." };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "course.created", targetType: "course", targetId: data as string, details: { title: parsed.data.title } });
  refresh(slug);
  redirect(`/a/${slug}/studio/courses/${data}`);
}

export async function saveCourse(slug: string, id: string, input: CourseInput): Promise<ActionState> {
  const { agency, user } = await requirePublisher(slug);
  if (!isUuid(id)) return RELOAD;
  const parsed = courseInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  const { error } = await save(agency.id, id, parsed.data);
  if (error) return { ok: false, message: saveError(error, "Couldn't save the course.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "course.changed", targetType: "course", targetId: id, details: { title: parsed.data.title, parts: parsed.data.parts.length } });
  refresh(slug);
  return { ok: true, message: "Course saved. Trainees who have it assigned see the change." };
}

export async function setCourseArchived(slug: string, id: string, archived: boolean): Promise<ActionState> {
  const { agency, user } = await requirePublisher(slug);
  if (!isUuid(id)) return RELOAD;
  const supabase = await createClient();
  const { data, error } = await supabase.from("courses").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id).eq("agency_id", agency.id).select("title");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't change the course.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: archived ? "course.archived" : "course.restored", targetType: "course", targetId: id, details: { title: data[0].title } });
  refresh(slug);
  return { ok: true, message: archived ? "Archived. It can't be assigned any more; assignments that have it keep it." : "Restored." };
}

export async function deleteCourse(slug: string, id: string): Promise<ActionState> {
  const { agency, user } = await requirePublisher(slug);
  if (!isUuid(id)) return RELOAD;
  const supabase = await createClient();
  const { data, error } = await supabase.from("courses").delete().eq("id", id).eq("agency_id", agency.id).select("title");
  if (error?.code === "23503") return { ok: false, message: "It's part of an assignment, so it can't be deleted. Archive it instead." };
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't delete the course.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "course.deleted", targetType: "course", targetId: id, details: { title: data[0].title } });
  refresh(slug);
  redirect(`/a/${slug}/studio/courses`);
}
