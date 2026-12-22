"use server";

import { reaches, type AgencyPlace, type LawPlace } from "@/lib/law/places";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { SubmitState } from "@/components/lesson/exercise-blocks";
import { aiErrorMessage } from "@/lib/ai/gateway";
import { recordAudit } from "@/lib/audit";
import { publishGate, type PublishState } from "@/lib/compliance/gate";
import { BLOCK_LABELS, lessonContentSchema, lessonProblems, tidyContent, type Block, type BlockKey, type LessonContent } from "@/lib/learn/blocks";
import { libraryProblems } from "@/lib/learn/check";
import { adaptLesson, type DemoLesson, type DemoModule } from "@/lib/learn/copy";
import { STARTER_NOTES, starterModule } from "@/lib/learn/starter";
import { MAX_INSTRUCTION_CHARS, MAX_INTENT_CHARS } from "@/lib/learn/generate";
import { AttemptError, submitAttempt } from "@/lib/learn/grading";
import { citableSources, loadLessonLibrary } from "@/lib/learn/library";
import { lessonSources } from "@/lib/learn/sources";
import { getLesson, getModule, getStaffKeys, getVersion, isUuid, lessonObjectives, listDrafts, listLessons, listSources, mayPublish } from "@/lib/learn/store";
import type { LessonForm, ModuleStatus } from "@/lib/learn/types";
import { findForLesson, nameRecipe, type FoundParts } from "@/lib/learn/choose";
import { SIZES, recipeInput, withoutPicks } from "@/lib/learn/recipe";
import { LessonWriterError, planModule, rewriteBlock, writeLesson, type LessonPlan } from "@/lib/learn/write";
import { mapLimit } from "@/lib/map-limit";
import { createClient } from "@/lib/supabase/server";
import { requireBuilder } from "@/lib/tenant/guards";
import { findLaw, findPolicy } from "@/lib/tutor/find";
import { makeRef, type TutorSource } from "@/lib/tutor/refs";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage, invalid } from "@/lib/validation";

const NOT_PUBLISHER: ActionState = { ok: false, message: "Only an agency admin can publish. Ask one to review and publish this." };
const uuid = z.uuid("Reload the page and try again.");

/** Anything here can change what Learn shows too. */
const refresh = (slug: string) => revalidatePath(`/a/${slug}`, "layout");

// ---------------------------------------------------------------------------------------------
// Modules
// ---------------------------------------------------------------------------------------------
const moduleDetails = z.object({
  title: z.string().trim().min(1, "Name the module.").max(160),
  description: z.string().trim().max(2000, "Keep the description under 2,000 characters."),
  categoryId: z.uuid().nullable(),
});
const DUPLICATE_MODULE = "A module with that name already exists.";

export async function createModule(slug: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { agency, user } = await requireBuilder(slug);
  const parsed = moduleDetails.safeParse({ title: formData.get("title"), description: formData.get("description") ?? "", categoryId: formData.get("categoryId") || null });
  if (!parsed.success) return invalid(parsed.error);
  const supabase = await createClient();
  const { count } = await supabase.from("modules").select("id", { count: "exact", head: true }).eq("agency_id", agency.id);
  const { data, error } = await supabase
    .from("modules")
    .insert({ agency_id: agency.id, title: parsed.data.title, description: parsed.data.description, category_id: parsed.data.categoryId, sort_order: count ?? 0, created_by: user.id })
    .select("id")
    .single();
  if (error || !data) return { ok: false, message: error?.code === "23505" ? DUPLICATE_MODULE : dbErrorMessage(error, "Couldn't create the module.") };
  refresh(slug);
  redirect(`/a/${slug}/studio/modules/${data.id}`);
}

const moduleInput = moduleDetails.extend({ requires: z.array(z.uuid()).max(20) });
export type ModuleInput = z.input<typeof moduleInput>;

export async function saveModule(slug: string, id: string, input: ModuleInput): Promise<ActionState> {
  const { agency } = await requireBuilder(slug);
  const parsed = moduleInput.safeParse(input);
  if (!parsed.success || !isUuid(id)) return parsed.success ? { ok: false, message: "Reload the page and try again." } : { ok: false, message: parsed.error.issues[0]?.message };
  const { title, description, categoryId, requires } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.from("modules").update({ title, description, category_id: categoryId }).eq("id", id).eq("agency_id", agency.id).select("id");
  if (error || !data?.length) return { ok: false, message: error?.code === "23505" ? DUPLICATE_MODULE : dbErrorMessage(error, "Couldn't save the module.") };

  const { data: now } = await supabase.from("module_prerequisites").select("requires_module_id").eq("agency_id", agency.id).eq("module_id", id);
  const before = (now ?? []).map((p) => p.requires_module_id as string);
  const gone = before.filter((r) => !requires.includes(r));
  const added = requires.filter((r) => r !== id && !before.includes(r));
  if (gone.length) {
    const { error: e } = await supabase.from("module_prerequisites").delete().eq("agency_id", agency.id).eq("module_id", id).in("requires_module_id", gone);
    if (e) return { ok: false, message: dbErrorMessage(e, "Couldn't save the modules to finish first.") };
  }
  if (added.length) {
    const { error: e } = await supabase.from("module_prerequisites").insert(added.map((r) => ({ agency_id: agency.id, module_id: id, requires_module_id: r })));
    if (e) return { ok: false, message: dbErrorMessage(e, "Couldn't save the modules to finish first.") };
  }
  refresh(slug);
  return { ok: true, message: "Module saved." };
}

const STATUS_DONE: Record<ModuleStatus, string> = {
  published: "Published. Trainees can see the module now.",
  draft: "Unpublished. Trainees can't see the module until it's published again.",
  archived: "Archived.",
};

export async function setModuleStatus(slug: string, id: string, status: ModuleStatus): Promise<ActionState> {
  const { agency, membership, user } = await requireBuilder(slug);
  const parsed = z.enum(["draft", "published", "archived"]).safeParse(status);
  if (!parsed.success || !isUuid(id)) return { ok: false, message: "Reload the page and try again." };
  if (status === "published") {
    if (!mayPublish(agency, membership.role)) return NOT_PUBLISHER;
    const lessons = await listLessons(agency.id, id);
    if (!lessons.some((l) => l.current_version_id && !l.archived_at)) return { ok: false, message: "Publish at least one lesson first." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from("modules").update({ status }).eq("id", id).eq("agency_id", agency.id).select("title");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't change the module.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: `module.${status === "draft" ? "unpublished" : status}`, targetType: "module", targetId: id, details: { title: data[0].title } });
  refresh(slug);
  return { ok: true, message: STATUS_DONE[status] };
}

export async function deleteModule(slug: string, id: string): Promise<ActionState> {
  const { agency, user } = await requireBuilder(slug);
  if (!isUuid(id)) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("modules").delete().eq("id", id).eq("agency_id", agency.id).select("title");
  if (error?.code === "23503") return { ok: false, message: "People have already worked on this module, so it can't be deleted. Archive it instead to keep their results." };
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't delete the module.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "module.deleted", targetType: "module", targetId: id, details: { title: data[0].title } });
  refresh(slug);
  redirect(`/a/${slug}/studio`);
}

const orderInput = z.array(z.uuid()).max(500);

/** Saves the order of modules or of a module's lessons. Only rows that moved are written. */
async function saveOrder(slug: string, table: "modules" | "lessons", ids: string[]): Promise<ActionState> {
  const { agency } = await requireBuilder(slug);
  const parsed = orderInput.safeParse(ids);
  if (!parsed.success) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { data: rows } = await supabase.from(table).select("id, sort_order").eq("agency_id", agency.id).in("id", parsed.data);
  const now = new Map((rows ?? []).map((r) => [r.id as string, r.sort_order as number]));
  for (const [i, id] of parsed.data.entries()) {
    if (!now.has(id) || now.get(id) === i) continue;
    const { error } = await supabase.from(table).update({ sort_order: i }).eq("id", id).eq("agency_id", agency.id);
    if (error) {
      refresh(slug);
      return { ok: false, message: dbErrorMessage(error, "Couldn't save the order.") };
    }
  }
  refresh(slug);
  return { ok: true, message: "Order saved." };
}
export const reorderModules = async (slug: string, ids: string[]) => saveOrder(slug, "modules", ids);
export const reorderLessons = async (slug: string, ids: string[]) => saveOrder(slug, "lessons", ids);

// ---------------------------------------------------------------------------------------------
// Lessons
// ---------------------------------------------------------------------------------------------
export async function createLesson(slug: string, moduleId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { agency, user } = await requireBuilder(slug);
  const parsed = z.object({ title: z.string().trim().min(1, "Name the lesson.").max(160) }).safeParse({ title: formData.get("title") });
  if (!parsed.success) return invalid(parsed.error);
  if (!isUuid(moduleId)) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const siblings = await listLessons(agency.id, moduleId);
  const { data, error } = await supabase
    .from("lessons")
    .insert({ agency_id: agency.id, module_id: moduleId, title: parsed.data.title, sort_order: siblings.reduce((n, l) => Math.max(n, l.sort_order + 1), 0), created_by: user.id })
    .select("id")
    .single();
  if (error || !data) return { ok: false, message: dbErrorMessage(error, "Couldn't add the lesson.") };
  const { error: draftError } = await supabase.rpc("create_lesson_draft", { p_lesson_id: data.id });
  if (draftError) return { ok: false, message: dbErrorMessage(draftError, "The lesson was added, but its first draft couldn't be started. Open it to try again.") };
  refresh(slug);
  redirect(`/a/${slug}/studio/lessons/${data.id}`);
}

const lessonDetails = z.object({
  title: z.string().trim().min(1, "Name the lesson.").max(160),
  summary: z.string().trim().max(1000, "Keep the summary under 1,000 characters."),
  brief: z.string().trim().max(6000, "Keep the plan under 6,000 characters."),
  objectiveIds: z.array(z.uuid()).max(50),
});
export type LessonDetails = z.input<typeof lessonDetails>;

export async function saveLessonDetails(slug: string, id: string, input: LessonDetails): Promise<ActionState> {
  const { agency } = await requireBuilder(slug);
  const parsed = lessonDetails.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  if (!isUuid(id)) return { ok: false, message: "Reload the page and try again." };
  const { objectiveIds, ...details } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.from("lessons").update(details).eq("id", id).eq("agency_id", agency.id).select("id");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't save the lesson's details.") };

  let drop = supabase.from("lesson_objectives").delete().eq("agency_id", agency.id).eq("lesson_id", id);
  if (objectiveIds.length) drop = drop.not("objective_id", "in", `(${objectiveIds.join(",")})`);
  const { error: dropError } = await drop;
  const { error: addError } = objectiveIds.length
    ? await supabase
        .from("lesson_objectives")
        .upsert(objectiveIds.map((o) => ({ agency_id: agency.id, lesson_id: id, objective_id: o })), { onConflict: "lesson_id,objective_id", ignoreDuplicates: true })
    : { error: null };
  if (dropError || addError) return { ok: false, message: dbErrorMessage(dropError ?? addError, "Couldn't save the objectives.") };
  refresh(slug);
  return { ok: true, message: "Details saved." };
}

export async function setLessonArchived(slug: string, id: string, archived: boolean): Promise<ActionState> {
  const { agency } = await requireBuilder(slug);
  if (!isUuid(id)) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("lessons")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", id)
    .eq("agency_id", agency.id)
    .select("id");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't change the lesson.") };
  refresh(slug);
  return { ok: true, message: archived ? "Archived. Trainees can't see the lesson any more." : "Restored." };
}

export async function deleteLesson(slug: string, id: string): Promise<ActionState> {
  const { agency, user } = await requireBuilder(slug);
  if (!isUuid(id)) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("lessons").delete().eq("id", id).eq("agency_id", agency.id).select("title, module_id");
  if (error?.code === "23503") return { ok: false, message: "People have already worked on this lesson, so it can't be deleted. Archive it instead to keep their results." };
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't delete the lesson.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "lesson.deleted", targetType: "lesson", targetId: id, details: { title: data[0].title } });
  refresh(slug);
  redirect(`/a/${slug}/studio/modules/${data[0].module_id}`);
}

// ---------------------------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------------------------
export async function startDraft(slug: string, lessonId: string): Promise<ActionState> {
  await requireBuilder(slug);
  if (!isUuid(lessonId)) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_lesson_draft", { p_lesson_id: lessonId });
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't start a draft.") };
  refresh(slug);
  return { ok: true, message: "Draft started. Trainees keep the published version until you publish this one." };
}

/** Throws away a draft of a lesson that has a published version. */
export async function discardDraft(slug: string, versionId: string): Promise<ActionState> {
  const { agency } = await requireBuilder(slug);
  if (!isUuid(versionId)) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("lesson_versions").delete().eq("id", versionId).eq("agency_id", agency.id).eq("status", "draft").select("id");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't discard the draft.") };
  refresh(slug);
  return { ok: true, message: "Draft discarded." };
}

/** Says which block a validation problem is in, in words. */
function contentError(error: z.ZodError, input: LessonContent): string {
  const issue = error.issues[0];
  const at = typeof issue?.path[1] === "number" ? issue.path[1] : input.blocks.findIndex((b) => b.id === issue?.path[1]);
  const block = input.blocks[at];
  const reason = issue?.code === "too_big" ? "something in it is too long." : "something in it isn't valid.";
  return block ? `Block ${at + 1} (${block.title || BLOCK_LABELS[block.type]}): ${reason}` : (issue?.message ?? "The lesson couldn't be saved.");
}

export type SaveState = ActionState & {
  /** Send it back with the next save, so two people can't overwrite each other. */
  updatedAt?: string;
  sources?: TutorSource[];
  /** Citations that aren't in the agency's library. */
  missing?: string[];
  /** What the AI writer left out, for whoever reviews the lesson. */
  notes?: string[];
};

const CHANGED: SaveState = { ok: false, message: "Someone else changed this draft since you opened it. Copy anything you want to keep, then reload the page." };

async function storeDraft(slug: string, versionId: string, content: LessonContent, opts: { refreshSources?: boolean; fromAi?: boolean; notes?: string[] } = {}): Promise<SaveState> {
  const { agency } = await requireBuilder(slug);
  const supabase = await createClient();
  const { sources, missing } = await lessonSources(supabase, agency.id, content.blocks, await listSources(agency.id, versionId), { refresh: opts.refreshSources });
  const { error } = await supabase.rpc("save_lesson_draft", {
    p_version_id: versionId,
    p_blocks: content.blocks,
    p_keys: content.keys,
    p_sources: sources,
    ...(opts.fromAi && { p_ai_generated: true }),
    ...(opts.notes && { p_review_notes: opts.notes }),
  });
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't save the lesson.") };
  const saved = await getVersion(agency.id, versionId);
  refresh(slug);
  return { ok: true, message: "Draft saved.", updatedAt: saved?.updated_at, sources: await citableSources(agency.id, sources), missing };
}

/** Saves the draft with the AI writer's notes that haven't been dealt with yet. */
export async function saveDraft(slug: string, versionId: string, input: LessonContent, notes: string[], loadedAt: string): Promise<SaveState> {
  const { agency } = await requireBuilder(slug);
  const parsed = lessonContentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: contentError(parsed.error, input) };
  const left = z.array(z.string().max(2_000)).safeParse(notes);
  const version = isUuid(versionId) ? await getVersion(agency.id, versionId) : null;
  if (version?.status !== "draft") return { ok: false, message: "This draft isn't there any more. Reload the page." };
  if (version.updated_at !== loadedAt) return CHANGED;
  return storeDraft(slug, versionId, tidyContent(parsed.data), { notes: left.data?.slice(0, 60) });
}

/** Records the lesson's sources as they are in the library now, once someone has checked the lesson against them. */
export async function acceptCurrentSources(slug: string, versionId: string): Promise<SaveState> {
  const { agency } = await requireBuilder(slug);
  const version = isUuid(versionId) ? await getVersion(agency.id, versionId) : null;
  if (version?.status !== "draft") return { ok: false, message: "This draft isn't there any more. Reload the page." };
  const result = await storeDraft(slug, versionId, { blocks: version.blocks, keys: (await getStaffKeys(agency.id, versionId)).keys }, { refreshSources: true });
  return result.ok ? { ...result, message: "Marked as checked against the current text." } : result;
}

/** `note`: why it's published although the compliance check found something serious, or couldn't be done. */
export async function publishLesson(slug: string, versionId: string, note = ""): Promise<PublishState> {
  const { agency, membership, user } = await requireBuilder(slug);
  if (!mayPublish(agency, membership.role)) return NOT_PUBLISHER;
  const version = isUuid(versionId) ? await getVersion(agency.id, versionId) : null;
  if (version?.status !== "draft") return { ok: false, message: "This draft isn't there any more. Reload the page." };
  const content: LessonContent = { blocks: version.blocks, keys: (await getStaffKeys(agency.id, versionId)).keys };
  const supabase = await createClient();
  const [library, { missing }] = await Promise.all([
    loadLessonLibrary(agency.id, content.blocks),
    lessonSources(supabase, agency.id, content.blocks, await listSources(agency.id, versionId)),
  ]);
  const problems = [...lessonProblems(content), ...libraryProblems(content, library)];
  if (content.blocks.length === 0) return { ok: false, message: "Add some content before publishing." };
  if (problems.length) return { ok: false, message: `${problems.length === 1 ? "1 thing needs" : `${problems.length} things need`} fixing before this can be published.` };
  if (missing.length) return { ok: false, message: `The text cites ${missing.length === 1 ? "a source that isn't" : `${missing.length} sources that aren't`} in your library (${missing.slice(0, 3).join(", ")}). Remove or replace ${missing.length === 1 ? "it" : "them"} first.` };

  const gate = await publishGate(agency.id, { kind: "lesson", versionId }, note);
  if (!gate.ok) return gate;
  const { error } = await supabase.rpc("publish_lesson", { p_version_id: versionId, p_note: gate.note });
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't publish the lesson.") };
  const { data: lesson } = await supabase.from("lessons").select("title, module:modules!inner(title, status)").eq("id", version.lesson_id).maybeSingle();
  const row = lesson as unknown as { title: string; module: { title: string; status: ModuleStatus } } | null;
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "lesson.published", targetType: "lesson", targetId: version.lesson_id, details: { title: row?.title, version: version.version_no, ...(gate.note && { note: gate.note }) } });
  refresh(slug);
  return { ok: true, message: row && row.module.status !== "published" ? `Published. Trainees will see it once the module "${row.module.title}" is published too.` : "Published. Trainees can see it now." };
}

/**
 * Publishes a lesson's draft by the lesson, for publishing a module's lessons together. The same checks apply as on
 * the lesson's own page: it can come back needing a compliance check first, or a person's decision about a serious
 * finding, which only the lesson's page can take.
 */
export async function publishLessonDraft(slug: string, lessonId: string): Promise<PublishState> {
  const { agency } = await requireBuilder(slug);
  if (!isUuid(lessonId)) return { ok: false, message: "Reload the page and try again." };
  const draft = (await listDrafts(agency.id, [lessonId])).get(lessonId);
  if (!draft) return { ok: false, message: "It has no draft to publish. Reload the page." };
  return publishLesson(slug, draft.id);
}

// ---------------------------------------------------------------------------------------------
// Helpers for the editor and preview
// ---------------------------------------------------------------------------------------------
/** Checks an exercise in a preview. Nothing is recorded. */
export async function previewBlock(slug: string, versionId: string, blockId: string, input: unknown): Promise<SubmitState> {
  const { agency, user } = await requireBuilder(slug);
  try {
    const version = isUuid(versionId) ? await getVersion(agency.id, versionId) : null;
    if (!version) throw new AttemptError("This draft isn't there any more. Reload the page.");
    const block = version.blocks.find((b) => b.id === blockId);
    const form = block?.type === "form_practice" ? (await loadLessonLibrary(agency.id, [block])).forms[block.formVersionId] : undefined;
    return { ok: true, ...(await submitAttempt({ supabase: await createClient(), agency, userId: user.id }, version, blockId, form, input, { recordFor: null })) };
  } catch (error) {
    if (error instanceof AttemptError) return { ok: false, message: error.message };
    console.error("Preview failed", error);
    return { ok: false, message: "That couldn't be checked. Try again." };
  }
}

/** Passages a lesson can cite, best matches first. */
export async function findSources(slug: string, query: string, where: "law" | "policy"): Promise<{ sources: TutorSource[]; message?: string }> {
  const { agency, user } = await requireBuilder(slug);
  const parsed = z.string().trim().min(2, "Type at least two letters.").max(300).safeParse(query);
  if (!parsed.success) return { sources: [], message: parsed.error.issues[0]?.message };
  const ctx = { supabase: await createClient(), agency, userId: user.id };
  try {
    const sources = where === "law" ? await findLaw(ctx, parsed.data, { trainingOnly: true, sections: 8, cases: 5, feature: "lesson_sources" }) : await findPolicy(ctx, parsed.data, 8);
    return { sources, message: sources.length ? undefined : where === "law" ? "Nothing in your training set matches." : "Nothing in your documents matches." };
  } catch (error) {
    console.error("Source search failed", error);
    return { sources: [], message: "The search didn't work. Try again." };
  }
}

/** What in the library fits a lesson, part by part, best matches first, for choosing what it uses. */
export async function findLessonParts(slug: string, query: string): Promise<{ found?: FoundParts; message?: string }> {
  const { agency, user } = await requireBuilder(slug);
  const parsed = z.string().trim().max(MAX_INTENT_CHARS).safeParse(query);
  if (!parsed.success) return { message: "Search for a few words." };
  try {
    return { found: await findForLesson({ supabase: await createClient(), agency, userId: user.id }, parsed.data) };
  } catch (error) {
    console.error("Searching the library for a lesson failed", error);
    return { message: "The search didn't work. Try again." };
  }
}

/** A published form with its page images and cells, for filling in answers. */
export async function loadForm(slug: string, formId: string): Promise<LessonForm | null> {
  const { agency } = await requireBuilder(slug);
  if (!uuid.safeParse(formId).success) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("department_forms").select("id, current_version_id").eq("agency_id", agency.id).eq("id", formId).maybeSingle();
  if (!data?.current_version_id) return null;
  const block: Block = { id: "form", type: "form_practice", title: "", formId, formVersionId: data.current_version_id, instructions: "", facts: "" };
  return (await loadLessonLibrary(agency.id, [block])).forms[data.current_version_id] ?? null;
}

// ---------------------------------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------------------------------
const writerMessage = (error: unknown) => (error instanceof LessonWriterError ? error.message : aiErrorMessage(error, "That didn't finish. Try again."));

/** A module name nobody in the agency has used, and the place after its last module. */
async function freeTitle(agencyId: string, wanted: string): Promise<{ title: string; position: number }> {
  const supabase = await createClient();
  const { data } = await supabase.from("modules").select("title").eq("agency_id", agencyId).limit(1000);
  const taken = new Set((data ?? []).map((m) => m.title.toLowerCase()));
  let title = wanted;
  for (let n = 2; taken.has(title.toLowerCase()); n++) title = `${wanted.slice(0, 150)} (${n})`;
  return { title, position: taken.size };
}

export type PlanState = ActionState & { moduleId?: string; lessons?: number; gaps?: string[] };

/** Plans a module with AI and creates it as a draft: lessons with a written plan each, and no content yet. */
const planInput = z.object({
  intent: z.string().trim().min(10, "Say a little more about what trainees should learn.").max(MAX_INTENT_CHARS, "That's too long. Keep it to the main points."),
  categoryId: z.uuid().nullable(),
  /** From Build: how many lessons, and what goes in them. Without it, AI decides both. */
  made: z.object({ count: z.enum(SIZES), recipe: recipeInput }).optional(),
});
export type PlanInput = z.input<typeof planInput>;

export async function planModuleWithAi(slug: string, input: PlanInput): Promise<PlanState> {
  const { agency, user } = await requireBuilder(slug);
  const parsed = planInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { intent, categoryId, made } = parsed.data;
  let plan;
  try {
    const ctx = { supabase, agency, userId: user.id };
    plan = await planModule(ctx, intent, categoryId, made && { count: made.count, recipe: await nameRecipe(ctx, made.recipe) });
  } catch (error) {
    return { ok: false, message: writerMessage(error) };
  }

  const { title, position } = await freeTitle(agency.id, plan.title);
  const { data: created, error } = await supabase
    .from("modules")
    .insert({ agency_id: agency.id, title, description: plan.description, category_id: plan.categoryId, sort_order: position, ai_generated: true, created_by: user.id })
    .select("id")
    .single();
  if (error || !created) return { ok: false, message: dbErrorMessage(error, "The plan was made, but it couldn't be saved.") };

  const { data: lessons, error: lessonError } = await supabase
    .from("lessons")
    .insert(plan.lessons.map((l, i) => ({ agency_id: agency.id, module_id: created.id, title: l.title, summary: l.summary, brief: l.brief, sort_order: i, created_by: user.id })))
    .select("id, sort_order");
  if (lessonError || !lessons) {
    await supabase.from("modules").delete().eq("id", created.id).eq("agency_id", agency.id);
    return { ok: false, message: dbErrorMessage(lessonError, "The plan was made, but its lessons couldn't be saved.") };
  }
  const links = lessons.flatMap((l) => plan.lessons[l.sort_order].objectiveIds.map((o) => ({ agency_id: agency.id, lesson_id: l.id, objective_id: o })));
  if (links.length) {
    const { error: linkError } = await supabase.from("lesson_objectives").insert(links);
    if (linkError) console.error("lesson_objectives insert failed", linkError.message);
  }
  refresh(slug);
  return { ok: true, moduleId: created.id, lessons: lessons.length, gaps: plan.gaps };
}

async function loadPlan(agencyId: string, lessonId: string): Promise<LessonPlan> {
  const lesson = await getLesson(agencyId, lessonId);
  const [module, siblings, objectives] = await Promise.all([getModule(agencyId, lesson.module_id), listLessons(agencyId, lesson.module_id), lessonObjectives(agencyId, [lesson.id])]);
  return { module, lesson, siblings: siblings.filter((l) => !l.archived_at || l.id === lesson.id), objectives: objectives.get(lesson.id) ?? [] };
}

export type WriteState = SaveState & { content?: LessonContent };

/**
 * Writes a lesson's draft with AI. Without an instruction it only fills an empty draft; with one it
 * rewrites what's there. Nothing reaches trainees until someone publishes it.
 */
export async function writeLessonWithAi(slug: string, lessonId: string, instruction = ""): Promise<WriteState> {
  const { agency, user } = await requireBuilder(slug);
  const wanted = z.string().trim().max(MAX_INSTRUCTION_CHARS, "Keep it to a few sentences.").safeParse(instruction);
  if (!wanted.success) return { ok: false, message: wanted.error.issues[0]?.message };
  const plan = await loadPlan(agency.id, lessonId);
  const supabase = await createClient();
  const { data: versionId, error } = await supabase.rpc("create_lesson_draft", { p_lesson_id: lessonId });
  const draft = error ? null : await getVersion(agency.id, versionId as string);
  if (!draft) return { ok: false, message: dbErrorMessage(error, "Couldn't start a draft.") };
  if (draft.blocks.length && !wanted.data) return { ok: false, message: "This lesson already has content. Say how you'd like it rewritten." };

  let written;
  try {
    const current = draft.blocks.length ? { current: { blocks: draft.blocks, keys: (await getStaffKeys(agency.id, draft.id)).keys }, instruction: wanted.data } : undefined;
    written = await writeLesson({ supabase, agency, userId: user.id }, plan, current);
  } catch (e) {
    return { ok: false, message: writerMessage(e) };
  }
  // Writing takes minutes. Don't overwrite what someone did in the meantime.
  if ((await getVersion(agency.id, draft.id))?.updated_at !== draft.updated_at) return { ...CHANGED, message: "Someone changed this lesson while a new version was being written, so the new version wasn't saved." };
  const saved = await storeDraft(slug, draft.id, written.content, { fromAi: true, notes: written.notes });
  return saved.ok ? { ...saved, message: "Draft written. Review it before you publish it.", content: written.content, notes: written.notes } : saved;
}

export type BlockState = ActionState & { block?: Block; key?: BlockKey; notes?: string[]; sources?: TutorSource[] };

/** Rewrites one block of the lesson as it is in the editor. The editor saves the result. */
export async function rewriteBlockWithAi(slug: string, lessonId: string, input: LessonContent, blockId: string, instruction: string): Promise<BlockState> {
  const { agency, user } = await requireBuilder(slug);
  const parsed = lessonContentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: contentError(parsed.error, input) };
  const wanted = z.string().trim().max(MAX_INSTRUCTION_CHARS, "Keep it to a few sentences.").safeParse(instruction);
  if (!wanted.success) return { ok: false, message: wanted.error.issues[0]?.message };
  const plan = await loadPlan(agency.id, lessonId);
  const supabase = await createClient();
  try {
    const result = await rewriteBlock({ supabase, agency, userId: user.id }, plan, parsed.data, blockId, wanted.data);
    const { sources } = await lessonSources(supabase, agency.id, [result.block], []);
    return { ok: true, ...result, sources: await citableSources(agency.id, sources) };
  } catch (error) {
    return { ok: false, message: writerMessage(error) };
  }
}

// ---------------------------------------------------------------------------------------------
// Demo modules
// ---------------------------------------------------------------------------------------------
/** Refs of the shared or own law and cases in these blocks that this agency can use: its state's and federal. */
async function usableLaw(agency: { id: string } & AgencyPlace, lessons: DemoLesson[]): Promise<Set<string>> {
  const supabase = await createClient();
  const { sources } = await lessonSources(supabase, agency.id, lessons.flatMap((l) => l.blocks), []);
  const laws = sources.flatMap((s) => s.law_section_id ?? []);
  const cases = sources.flatMap((s) => s.case_id ?? []);
  const places = ["US", ...(agency.state ? [agency.state] : [])];
  const [{ data: sections }, { data: opinions }] = await Promise.all([
    laws.length ? supabase.from("law_sections").select("id, source:law_sources!inner(level, jurisdiction, county, city)").in("id", laws).is("removed_at", null).in("source.jurisdiction", places) : { data: [] },
    cases.length ? supabase.from("case_law").select("id").in("id", cases).in("jurisdiction", places) : { data: [] },
  ]);
  return new Set([...((sections ?? []) as unknown as { id: string; source: LawPlace }[]).filter((s) => reaches(s.source, agency)).map((s) => makeRef("law", s.id)), ...(opinions ?? []).map((c) => makeRef("case", c.id))]);
}

/** Copies one of the demo agency's published modules into this agency as drafts to adapt. */
export async function copyDemoModule(slug: string, demoModuleId: string): Promise<ActionState> {
  const { agency, user } = await requireBuilder(slug);
  if (agency.is_demo || !isUuid(demoModuleId)) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_demo_module", { p_module_id: demoModuleId });
  const demo = data as DemoModule | null;
  if (error || !demo?.lessons?.length) return { ok: false, message: "That demo module isn't available any more." };

  const usable = await usableLaw(agency, demo.lessons);
  const { title, position } = await freeTitle(agency.id, demo.title);
  const { data: created, error: moduleError } = await supabase
    .from("modules")
    .insert({ agency_id: agency.id, title, description: demo.description, sort_order: position, ai_generated: demo.lessons.some((l) => l.ai_generated), created_by: user.id })
    .select("id")
    .single();
  if (moduleError || !created) return { ok: false, message: dbErrorMessage(moduleError, "Couldn't copy the module.") };

  const { data: lessons, error: lessonError } = await supabase
    .from("lessons")
    .insert(demo.lessons.map((l, i) => ({ agency_id: agency.id, module_id: created.id, title: l.title, summary: l.summary, brief: withoutPicks(l.brief), sort_order: i, created_by: user.id })))
    .select("id, sort_order");
  const problems = lessonError
    ? [lessonError.message]
    : (
        await mapLimit(lessons ?? [], 4, async (row) => {
          const lesson = demo.lessons[row.sort_order];
          const { data: versionId, error: draftError } = await supabase.rpc("create_lesson_draft", { p_lesson_id: row.id });
          if (draftError) return draftError.message;
          const { content, notes } = adaptLesson(lesson, usable);
          const saved = await storeDraft(slug, versionId as string, content, { fromAi: lesson.ai_generated, notes });
          return saved.ok ? null : (saved.message ?? "not saved");
        })
      ).filter((m) => m !== null);
  if (problems.length) {
    console.error("Copying a demo module failed", problems);
    await supabase.from("modules").delete().eq("id", created.id).eq("agency_id", agency.id);
    return { ok: false, message: "The module couldn't be copied. Try again." };
  }
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "module.copied_from_demo", targetType: "module", targetId: created.id, details: { title, demo_module_id: demoModuleId } });
  refresh(slug);
  redirect(`/a/${slug}/studio/modules/${created.id}`);
}

/**
 * Adds one of Elassan's starter modules to the agency's studio, as drafts to read and publish. Starter lessons cite no
 * law and no policy, so unlike a demo module nothing has to come out first; each carries a note asking for a read
 * against the agency's own rules.
 */
export async function addStarterModule(slug: string, key: string): Promise<ActionState> {
  const { agency, user } = await requireBuilder(slug);
  const starter = starterModule(key);
  if (!starter) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { title, position } = await freeTitle(agency.id, starter.title);
  const { data: created, error: moduleError } = await supabase
    .from("modules")
    .insert({ agency_id: agency.id, title, description: starter.description, sort_order: position, ai_generated: false, created_by: user.id })
    .select("id")
    .single();
  if (moduleError || !created) return { ok: false, message: dbErrorMessage(moduleError, "Couldn't add the module.") };

  const { data: lessons, error: lessonError } = await supabase
    .from("lessons")
    .insert(starter.lessons.map((l, i) => ({ agency_id: agency.id, module_id: created.id, title: l.title, summary: l.summary, brief: l.brief, sort_order: i, created_by: user.id })))
    .select("id, sort_order");
  const problems = lessonError
    ? [lessonError.message]
    : (
        await mapLimit(lessons ?? [], 4, async (row) => {
          const { data: versionId, error: draftError } = await supabase.rpc("create_lesson_draft", { p_lesson_id: row.id });
          if (draftError) return draftError.message;
          const saved = await storeDraft(slug, versionId as string, tidyContent(starter.lessons[row.sort_order].content), { notes: STARTER_NOTES });
          return saved.ok ? null : (saved.message ?? "not saved");
        })
      ).filter((m) => m !== null);
  if (problems.length) {
    console.error("Adding a starter module failed", problems);
    await supabase.from("modules").delete().eq("id", created.id).eq("agency_id", agency.id);
    return { ok: false, message: "The module couldn't be added. Try again." };
  }
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "module.added_starter", targetType: "module", targetId: created.id, details: { title, starter: starter.key } });
  refresh(slug);
  // Its page in Build, where it's read, published and assigned.
  redirect(`/a/${slug}/build/training/${created.id}`);
}

export async function clearReviewNotes(slug: string, versionId: string): Promise<ActionState> {
  const { agency } = await requireBuilder(slug);
  if (!isUuid(versionId)) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { error } = await supabase.from("lesson_keys").update({ review_notes: [] }).eq("agency_id", agency.id).eq("version_id", versionId);
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't clear the notes.") };
  refresh(slug);
  return { ok: true, message: "Notes cleared." };
}
