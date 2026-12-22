"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { aiErrorMessage } from "@/lib/ai/gateway";
import { recordAudit } from "@/lib/audit";
import { publishGate, type PublishState } from "@/lib/compliance/gate";
import { libraryProblems } from "@/lib/learn/check";
import { MAX_INSTRUCTION_CHARS, MAX_INTENT_CHARS, type PackForm } from "@/lib/learn/generate";
import { citableSources } from "@/lib/learn/library";
import { lessonSources } from "@/lib/learn/sources";
import { mergeRecipes, readRecipe } from "@/lib/learn/recipe";
import { isUuid, listLessons, mayPublish } from "@/lib/learn/store";
import type { LessonForm } from "@/lib/learn/types";
import { LessonWriterError } from "@/lib/learn/write";
import { requirementsFor } from "@/lib/policy/rules";
import { EMPTY_CONTENT, EMPTY_KEYS, TASK_LABELS, TASK_TYPES, asBlocks, readContent, scenarioProblems, scenarioSchema, tidyScenario, type FormAnswers, type Scenario } from "@/lib/scenarios/content";
import { MAX_PLANNED_SCENARIOS } from "@/lib/scenarios/generate";
import { scoreWork, type Scored } from "@/lib/scenarios/score";
import { getPlan, getScenario, getScenarioKeys, getScenarioVersion, listPolicyRules, listReportTypes, listScenarioSources, scenarioEvents, scenarioObjectives } from "@/lib/scenarios/store";
import type { PlayableVideo, ScenarioVersion } from "@/lib/scenarios/types";
import { workSchema } from "@/lib/scenarios/work";
import { footageLink, loadWorkForm, scenarioLibrary } from "@/lib/scenarios/workspace";
import { planScenarios, writeFormAnswers, writeScenario, type ScenarioBrief } from "@/lib/scenarios/write";
import { createClient } from "@/lib/supabase/server";
import { requireBuilder } from "@/lib/tenant/guards";
import type { TutorSource } from "@/lib/tutor/refs";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage, invalid } from "@/lib/validation";

const NOT_PUBLISHER: ActionState = { ok: false, message: "Only an agency admin can publish. Ask one to review and publish this." };
const RELOAD: ActionState = { ok: false, message: "Reload the page and try again." };
const GONE: ActionState = { ok: false, message: "This draft isn't there any more. Reload the page." };

const refresh = (slug: string) => revalidatePath(`/a/${slug}`, "layout");

// ---------------------------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------------------------
const pool = z.enum(["practice", "test"]);
const title = z.string().trim().min(1, "Name the scenario.").max(160);

export async function createScenario(slug: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { agency, user } = await requireBuilder(slug);
  const parsed = z.object({ title, categoryId: z.uuid().nullable(), pool }).safeParse({ title: formData.get("title"), categoryId: formData.get("categoryId") || null, pool: formData.get("pool") });
  if (!parsed.success) return invalid(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("scenarios")
    .insert({ agency_id: agency.id, title: parsed.data.title, category_id: parsed.data.categoryId, pool: parsed.data.pool, created_by: user.id })
    .select("id")
    .single();
  if (error || !data) return { ok: false, message: dbErrorMessage(error, "Couldn't create the scenario.") };
  const { error: draftError } = await supabase.rpc("create_scenario_draft", { p_scenario_id: data.id });
  if (draftError) return { ok: false, message: dbErrorMessage(draftError, "The scenario was created, but its first draft couldn't be started. Open it to try again.") };
  refresh(slug);
  redirect(`/a/${slug}/studio/scenarios/${data.id}`);
}

const details = z.object({
  title,
  categoryId: z.uuid().nullable(),
  pool,
  difficulty: z.enum(["basic", "intermediate", "advanced"]),
  brief: z.string().trim().max(6_000, "Keep the plan under 6,000 characters."),
  tasks: z.array(z.enum(TASK_TYPES)).max(TASK_TYPES.length),
  reportTypeId: z.uuid().nullable(),
  eventIds: z.array(z.uuid()).max(50),
  objectiveIds: z.array(z.uuid()).max(50),
});
export type ScenarioDetails = z.input<typeof details>;

/** Makes a scenario's links match a list of ids. */
async function setLinks(agencyId: string, scenarioId: string, table: "scenario_events" | "scenario_objectives", column: "event_tag_id" | "objective_id", ids: string[]) {
  const supabase = await createClient();
  let drop = supabase.from(table).delete().eq("agency_id", agencyId).eq("scenario_id", scenarioId);
  if (ids.length) drop = drop.not(column, "in", `(${ids.join(",")})`);
  const { error } = await drop;
  if (error || !ids.length) return error;
  return (await supabase.from(table).upsert(ids.map((id) => ({ agency_id: agencyId, scenario_id: scenarioId, [column]: id })), { onConflict: `scenario_id,${column}`, ignoreDuplicates: true })).error;
}

export async function saveScenarioDetails(slug: string, id: string, input: ScenarioDetails): Promise<ActionState> {
  const { agency } = await requireBuilder(slug);
  const parsed = details.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  if (!isUuid(id)) return RELOAD;
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.from("scenarios").update({ title: d.title, category_id: d.categoryId, pool: d.pool, difficulty: d.difficulty }).eq("id", id).eq("agency_id", agency.id).select("id");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't save the details.") };
  const { error: planError } = await supabase.from("scenario_plans").upsert({ scenario_id: id, agency_id: agency.id, brief: d.brief, tasks: d.tasks, report_type_id: d.reportTypeId }, { onConflict: "scenario_id" });
  const linkError = (await setLinks(agency.id, id, "scenario_events", "event_tag_id", d.eventIds)) ?? (await setLinks(agency.id, id, "scenario_objectives", "objective_id", d.objectiveIds));
  if (planError || linkError) return { ok: false, message: dbErrorMessage(planError ?? linkError, "Some of the details couldn't be saved.") };
  refresh(slug);
  return { ok: true, message: "Details saved." };
}

export async function setScenarioArchived(slug: string, id: string, archived: boolean): Promise<ActionState> {
  const { agency } = await requireBuilder(slug);
  if (!isUuid(id)) return RELOAD;
  const supabase = await createClient();
  const { data, error } = await supabase.from("scenarios").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id).eq("agency_id", agency.id).select("id");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't change the scenario.") };
  refresh(slug);
  return { ok: true, message: archived ? "Archived. Nobody can start it any more; finished work is kept." : "Restored." };
}

export async function deleteScenario(slug: string, id: string): Promise<ActionState> {
  const { agency, user } = await requireBuilder(slug);
  if (!isUuid(id)) return RELOAD;
  const supabase = await createClient();
  const { data, error } = await supabase.from("scenarios").delete().eq("id", id).eq("agency_id", agency.id).select("title");
  if (error?.code === "23503") return { ok: false, message: "People have already worked on this scenario, so it can't be deleted. Archive it instead to keep their results." };
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't delete the scenario.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "scenario.deleted", targetType: "scenario", targetId: id, details: { title: data[0].title } });
  refresh(slug);
  redirect(`/a/${slug}/studio/scenarios`);
}

// ---------------------------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------------------------
export async function startScenarioDraft(slug: string, scenarioId: string): Promise<ActionState> {
  await requireBuilder(slug);
  if (!isUuid(scenarioId)) return RELOAD;
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_scenario_draft", { p_scenario_id: scenarioId });
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't start a draft.") };
  refresh(slug);
  return { ok: true, message: "Draft started. Trainees keep getting the published version until you publish this one." };
}

export async function discardScenarioDraft(slug: string, versionId: string): Promise<ActionState> {
  const { agency } = await requireBuilder(slug);
  if (!isUuid(versionId)) return RELOAD;
  const supabase = await createClient();
  const { data, error } = await supabase.from("scenario_versions").delete().eq("id", versionId).eq("agency_id", agency.id).eq("status", "draft").select("id");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't discard the draft.") };
  refresh(slug);
  return { ok: true, message: "Draft discarded." };
}

export async function clearScenarioNotes(slug: string, versionId: string): Promise<ActionState> {
  const { agency } = await requireBuilder(slug);
  if (!isUuid(versionId)) return RELOAD;
  const supabase = await createClient();
  const { error } = await supabase.from("scenario_keys").update({ review_notes: [] }).eq("version_id", versionId).eq("agency_id", agency.id);
  return error ? { ok: false, message: dbErrorMessage(error, "Couldn't clear the notes.") } : { ok: true };
}

/** Says which part a validation problem is in, in words. */
function contentError(error: z.ZodError, { content }: Scenario): string {
  const issue = error.issues[0];
  const path = issue?.path ?? [];
  const at = path[1] === "tasks" ? (path[0] === "content" ? Number(path[2]) : content.tasks.findIndex((t) => t.id === path[2])) : -1;
  const task = content.tasks[at];
  const where = task ? task.title || TASK_LABELS[task.type] : path[1] === "transcript" ? "The transcript" : path[1] === "narrative" ? "The facts" : path[1] === "exhibits" ? "An exhibit" : "";
  return where ? `${where}: ${issue?.code === "too_big" ? "something in it is too long." : "something in it isn't valid."}` : (issue?.message ?? "The scenario couldn't be saved.");
}

export type ScenarioSaveState = ActionState & {
  /** Send it back with the next save, so two people can't overwrite each other. */
  updatedAt?: string;
  sources?: TutorSource[];
  /** Citations that aren't in the agency's library. */
  missing?: string[];
  notes?: string[];
};
const CHANGED: ScenarioSaveState = { ok: false, message: "Someone else changed this draft since you opened it. Copy anything you want to keep, then reload the page." };

async function storeDraft(slug: string, versionId: string, scenario: Scenario, opts: { refreshSources?: boolean; fromAi?: boolean; notes?: string[] } = {}): Promise<ScenarioSaveState> {
  const { agency } = await requireBuilder(slug);
  const supabase = await createClient();
  const { sources, missing } = await lessonSources(supabase, agency.id, asBlocks(scenario).blocks, await listScenarioSources(agency.id, versionId), { refresh: opts.refreshSources });
  const { error } = await supabase.rpc("save_scenario_draft", {
    p_version_id: versionId,
    p_content: scenario.content,
    p_keys: scenario.keys,
    p_sources: sources,
    ...(opts.fromAi && { p_ai_generated: true }),
    ...(opts.notes && { p_review_notes: opts.notes }),
  });
  if (error) return { ok: false, message: error.code === "23503" ? "That footage isn't in your library any more. Choose another." : dbErrorMessage(error, "Couldn't save the scenario.") };
  const saved = await getScenarioVersion(agency.id, versionId);
  refresh(slug);
  return { ok: true, message: "Draft saved.", updatedAt: saved?.updated_at, sources: await citableSources(agency.id, sources), missing };
}

async function draftOf(agencyId: string, versionId: string): Promise<ScenarioVersion | null> {
  const version = isUuid(versionId) ? await getScenarioVersion(agencyId, versionId) : null;
  return version?.status === "draft" ? version : null;
}

export async function saveScenarioDraft(slug: string, versionId: string, input: Scenario, notes: string[], loadedAt: string): Promise<ScenarioSaveState> {
  const { agency } = await requireBuilder(slug);
  const parsed = scenarioSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: contentError(parsed.error, input) };
  const left = z.array(z.string().max(2_000)).safeParse(notes);
  const version = await draftOf(agency.id, versionId);
  if (!version) return GONE;
  if (version.updated_at !== loadedAt) return CHANGED;
  return storeDraft(slug, versionId, tidyScenario(parsed.data), { notes: left.data?.slice(0, 60) });
}

/** Records the sources as they are in the library now, once someone has checked the scenario against them. */
export async function acceptScenarioSources(slug: string, versionId: string): Promise<ScenarioSaveState> {
  const { agency } = await requireBuilder(slug);
  const version = await draftOf(agency.id, versionId);
  if (!version) return GONE;
  const result = await storeDraft(slug, versionId, { content: version.content, keys: (await getScenarioKeys(agency.id, versionId)).keys }, { refreshSources: true });
  return result.ok ? { ...result, message: "Marked as checked against the current text." } : result;
}

/** `note`: why it's published although the compliance check found something serious, or couldn't be done. */
export async function publishScenario(slug: string, versionId: string, note = ""): Promise<PublishState> {
  const { agency, membership, user } = await requireBuilder(slug);
  if (!mayPublish(agency, membership.role)) return NOT_PUBLISHER;
  const version = await draftOf(agency.id, versionId);
  if (!version) return GONE;
  const scenario: Scenario = { content: version.content, keys: (await getScenarioKeys(agency.id, versionId)).keys };
  const supabase = await createClient();
  const blocks = asBlocks(scenario);
  const [library, { missing }] = await Promise.all([scenarioLibrary(agency.id, scenario), lessonSources(supabase, agency.id, blocks.blocks, await listScenarioSources(agency.id, versionId))]);
  const problems = [...scenarioProblems(scenario), ...libraryProblems(blocks, library)].length;
  if (problems) return { ok: false, message: `${problems === 1 ? "1 thing needs" : `${problems} things need`} fixing before this can be published.` };
  if (missing.length) return { ok: false, message: `The reviewer's guide cites something that isn't in your library (${missing.slice(0, 3).join(", ")}). Remove or replace it first.` };

  const gate = await publishGate(agency.id, { kind: "scenario", versionId }, note);
  if (!gate.ok) return gate;
  const { error } = await supabase.rpc("publish_scenario", { p_version_id: versionId, p_note: gate.note });
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't publish the scenario.") };
  const row = await getScenario(agency.id, version.scenario_id);
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "scenario.published", targetType: "scenario", targetId: row.id, details: { title: row.title, version: version.version_no, ...(gate.note && { note: gate.note }) } });
  refresh(slug);
  return { ok: true, message: row.pool === "practice" ? "Published. Trainees can practice it now." : "Published. You can assign it now." };
}

// ---------------------------------------------------------------------------------------------
// Trying it
// ---------------------------------------------------------------------------------------------
export type PreviewState = ActionState & { scored?: Scored; keys?: Scenario["keys"] };

/** Scores work done in a preview. Nothing is recorded. */
export async function scorePreview(slug: string, versionId: string, input: unknown, formsMode: "shown" | "identify"): Promise<PreviewState> {
  const { agency, user } = await requireBuilder(slug);
  const work = workSchema.safeParse(input);
  const version = isUuid(versionId) ? await getScenarioVersion(agency.id, versionId) : null;
  if (!work.success || !version) return work.success ? GONE : { ok: false, message: work.error.issues[0]?.message };
  try {
    const scenario = { content: version.content, keys: (await getScenarioKeys(agency.id, versionId)).keys };
    const scored = await scoreWork({ supabase: await createClient(), agency, userId: user.id }, scenario, work.data, { formsMode, written: "score", limited: false });
    return { ok: true, scored, keys: scenario.keys };
  } catch (error) {
    console.error("Preview failed", error);
    return { ok: false, message: "That couldn't be scored. Try again." };
  }
}

export async function loadPreviewForm(slug: string, formId: string, versionId: string): Promise<LessonForm | null> {
  const { agency } = await requireBuilder(slug);
  return isUuid(formId) && isUuid(versionId) ? loadWorkForm(agency.id, formId, versionId, true) : null;
}

/** A link to watch footage while editing. It's logged like any other. */
export async function watchFootage(slug: string, videoId: string): Promise<PlayableVideo> {
  const { agency, user } = await requireBuilder(slug);
  return isUuid(videoId) ? footageLink({ agencyId: agency.id, userId: user.id, purpose: "studio" }, videoId) : { missing: true };
}

// ---------------------------------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------------------------------
const writerMessage = (error: unknown) => (error instanceof LessonWriterError ? error.message : aiErrorMessage(error, "That didn't finish. Try again."));

const request = z.object({
  intent: z.string().trim().min(10, "Say a little more about what to test.").max(MAX_INTENT_CHARS, "That's too long. Keep it to the main points."),
  categoryId: z.uuid().nullable(),
  count: z.number().int().min(1).max(MAX_PLANNED_SCENARIOS),
  pool,
  difficulty: z.enum(["basic", "intermediate", "advanced"]).nullable(),
  tasks: z.array(z.enum(TASK_TYPES)).min(1, "Choose at least one task."),
  reportTypeId: z.uuid().nullable(),
  /** The topic the test is made for, when Build makes lessons and a test together. */
  moduleId: z.uuid().nullable().optional(),
  /** Footage the test is built on, with what happens in it, since AI can't watch it. */
  video: z.object({ id: z.uuid(), transcript: z.string().trim().min(40, "Say what happens in the video, in a few sentences at least, or paste its transcript.").max(20_000) }).nullable().optional(),
});
export type PlanRequest = z.input<typeof request>;
export type ScenarioPlanState = ActionState & { created?: number; gaps?: string[]; ids?: string[] };

/** Plans scenarios with AI and adds them as drafts: a name, a plan, events and objectives, and nothing written yet. */
export async function planScenariosWithAi(slug: string, input: PlanRequest): Promise<ScenarioPlanState> {
  const { agency, user } = await requireBuilder(slug);
  const parsed = request.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  let plan;
  try {
    const report = parsed.data.reportTypeId ? ((await listReportTypes(agency.id)).find((t) => t.id === parsed.data.reportTypeId) ?? null) : null;
    // A test made for a topic keeps to what went in its lessons.
    const lessons = parsed.data.moduleId ? (await listLessons(agency.id, parsed.data.moduleId)).filter((l) => !l.archived_at) : [];
    plan = await planScenarios({ supabase, agency, userId: user.id }, { ...parsed.data, report, recipe: mergeRecipes(lessons.map((l) => readRecipe(l.brief))) });
  } catch (error) {
    return { ok: false, message: writerMessage(error) };
  }
  // Ids are made here, so what belongs to each scenario can go in with it.
  const rows = plan.scenarios.map((s) => ({ ...s, id: crypto.randomUUID() }));
  const { error } = await supabase
    .from("scenarios")
    .insert(rows.map((s) => ({ id: s.id, agency_id: agency.id, title: s.title, category_id: parsed.data.categoryId, module_id: parsed.data.moduleId ?? null, pool: parsed.data.pool, difficulty: s.difficulty, created_by: user.id })));
  if (error) return { ok: false, message: dbErrorMessage(error, "The plan was made, but it couldn't be saved.") };
  const { error: planError } = await supabase
    .from("scenario_plans")
    .insert(rows.map((s) => ({ scenario_id: s.id, agency_id: agency.id, brief: s.brief, tasks: s.tasks, report_type_id: s.tasks.includes("report") ? parsed.data.reportTypeId : null })));
  if (planError) {
    await supabase.from("scenarios").delete().eq("agency_id", agency.id).in("id", rows.map((r) => r.id));
    return { ok: false, message: dbErrorMessage(planError, "The plan was made, but it couldn't be saved.") };
  }
  const events = rows.flatMap((s) => s.eventIds.map((e) => ({ agency_id: agency.id, scenario_id: s.id, event_tag_id: e })));
  const objectives = rows.flatMap((s) => s.objectiveIds.map((o) => ({ agency_id: agency.id, scenario_id: s.id, objective_id: o })));
  const linked = await Promise.all([events.length ? supabase.from("scenario_events").insert(events) : null, objectives.length ? supabase.from("scenario_objectives").insert(objectives) : null]);
  for (const r of linked) if (r?.error) console.error("Couldn't link a planned scenario", r.error.message);
  const { video } = parsed.data;
  if (video) {
    // A draft that already shows the footage, with what happens in it, for AI to write the rest from.
    const { data: cleared } = await supabase.from("video_assets").select("id").eq("agency_id", agency.id).eq("id", video.id).eq("ai_processing_allowed", true).maybeSingle();
    if (!cleared) return { ok: false, message: "That footage's notes aren't cleared for drafting. An admin can change that on the Footage page.", ids: rows.map((r) => r.id) };
    for (const r of rows) {
      const { data: versionId, error: draftError } = await supabase.rpc("create_scenario_draft", { p_scenario_id: r.id });
      const saved = draftError ? { ok: false, message: draftError.message } : await storeDraft(slug, versionId as string, { content: { ...EMPTY_CONTENT, media: { type: "footage", videoId: video.id, start: null, end: null } }, keys: { ...EMPTY_KEYS, transcript: video.transcript } });
      if (!saved.ok) return { ok: false, message: `The test was planned, but the footage couldn't be added to it: ${saved.message}`, ids: rows.map((x) => x.id) };
    }
  }
  refresh(slug);
  return { ok: true, created: rows.length, gaps: plan.gaps, ids: rows.map((r) => r.id) };
}

async function loadBrief(agencyId: string, scenarioId: string): Promise<ScenarioBrief> {
  const supabase = await createClient();
  const scenario = await getScenario(agencyId, scenarioId);
  const [plan, reportTypes, rules, eventIds, objectiveIds] = await Promise.all([getPlan(agencyId, scenarioId), listReportTypes(agencyId), listPolicyRules(agencyId), scenarioEvents(agencyId, scenarioId), scenarioObjectives(agencyId, scenarioId)]);
  const events = eventIds.get(scenarioId) ?? [];
  const objectives = objectiveIds.get(scenarioId) ?? [];
  const [{ data: eventRows }, { data: objectiveRows }] = await Promise.all([
    events.length ? supabase.from("event_tags").select("label").eq("agency_id", agencyId).in("id", events) : { data: [] },
    objectives.length ? supabase.from("objectives").select("code, title").eq("agency_id", agencyId).in("id", objectives) : { data: [] },
  ]);
  const needs = requirementsFor(rules, { categoryId: scenario.category_id, eventTagIds: events });
  return {
    title: scenario.title,
    brief: plan.brief,
    difficulty: scenario.difficulty,
    categoryId: scenario.category_id,
    tasks: plan.tasks.length ? plan.tasks : ["report"],
    reportType: reportTypes.find((t) => t.id === plan.report_type_id) ?? null,
    events: (eventRows ?? []).map((e) => e.label as string),
    objectives: (objectiveRows ?? []) as { code: string; title: string }[],
    requiredFormIds: [...needs.forms.keys()],
    ruledFormIds: [...new Set(rules.flatMap((r) => r.formIds))],
    requiredProcedureIds: [...needs.procedures.keys()],
  };
}

export type ScenarioWriteState = ScenarioSaveState & { scenario?: Scenario };

/**
 * Writes a scenario's draft with AI. Without an instruction it only fills a draft that has no tasks yet; with
 * one it rewrites what's there. Nothing reaches trainees until someone publishes it.
 */
export async function writeScenarioWithAi(slug: string, scenarioId: string, instruction = ""): Promise<ScenarioWriteState> {
  const { agency, user } = await requireBuilder(slug);
  const wanted = z.string().trim().max(MAX_INSTRUCTION_CHARS, "Keep it to a few sentences.").safeParse(instruction);
  if (!wanted.success) return { ok: false, message: wanted.error.issues[0]?.message };
  const brief = await loadBrief(agency.id, scenarioId);
  const supabase = await createClient();
  const { data: versionId, error } = await supabase.rpc("create_scenario_draft", { p_scenario_id: scenarioId });
  const draft = error ? null : await getScenarioVersion(agency.id, versionId as string);
  if (!draft) return { ok: false, message: dbErrorMessage(error, "Couldn't start a draft.") };
  if (draft.content.tasks.length && !wanted.data) return { ok: false, message: "This scenario already has tasks. Say how you'd like it rewritten." };

  const { media } = draft.content;
  if (media?.type === "footage") {
    const { data: video } = await supabase.from("video_assets").select("ai_processing_allowed").eq("agency_id", agency.id).eq("id", media.videoId).maybeSingle();
    if (!video?.ai_processing_allowed) return { ok: false, message: "This footage's transcript and notes aren't cleared for drafting. An admin can change that on the Footage page, or you can write the tasks yourself." };
  }

  let written;
  try {
    written = await writeScenario({ supabase, agency, userId: user.id }, brief, { content: draft.content, keys: (await getScenarioKeys(agency.id, draft.id)).keys }, wanted.data);
  } catch (e) {
    return { ok: false, message: writerMessage(e) };
  }
  // Writing takes minutes. Don't overwrite what someone did in the meantime.
  if ((await getScenarioVersion(agency.id, draft.id))?.updated_at !== draft.updated_at) return { ...CHANGED, message: "Someone changed this scenario while a new version was being written, so the new version wasn't saved." };
  const saved = await storeDraft(slug, draft.id, written.scenario, { fromAi: true, notes: written.notes });
  return saved.ok ? { ...saved, message: "Draft written. Review the facts and every answer before you publish it.", scenario: written.scenario, notes: written.notes } : saved;
}

export type FormAnswersState = ActionState & { answers?: FormAnswers; notes?: string[] };

/** Drafts one form's answers from the scenario as it is in the editor. The editor saves the result. */
export async function writeFormAnswersWithAi(slug: string, input: Scenario, form: LessonForm, before: FormAnswers | undefined): Promise<FormAnswersState> {
  const { agency, user } = await requireBuilder(slug);
  const parsed = scenarioSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: contentError(parsed.error, input) };
  if (!isUuid(form?.formId ?? "") || !isUuid(form?.versionId ?? "")) return RELOAD;
  const supabase = await createClient();
  const media = readContent(parsed.data.content).media;
  if (media?.type === "footage") {
    const { data: video } = await supabase.from("video_assets").select("ai_processing_allowed").eq("agency_id", agency.id).eq("id", media.videoId).maybeSingle();
    if (!video?.ai_processing_allowed) return { ok: false, message: "This footage's notes aren't cleared for drafting. An admin can change that on the Footage page." };
  }
  // The cells come from the library, not from the browser.
  const own = await loadWorkForm(agency.id, form.formId, form.versionId, true);
  if (!own) return { ok: false, message: "That form isn't in your library any more." };
  const pack: PackForm = { ref: "F1", formId: own.formId, versionId: own.versionId, name: own.name, description: "", fields: own.fields };
  try {
    return { ok: true, ...(await writeFormAnswers({ supabase, agency, userId: user.id }, parsed.data, pack, before)) };
  } catch (error) {
    return { ok: false, message: writerMessage(error) };
  }
}
