import "server-only";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { publishedLessonIds, listLessons, listModules } from "@/lib/learn/store";
import type { LessonToReview } from "./mastery";
import type { AiUsageReport, Objective, TrainingReport, TrainingStatus } from "./types";

// Figures for the dashboards. The database decides whose someone gets: an admin every trainee's, an FTO their own
// trainees', anyone their own.

export type Scope = { cohortId?: string | null; userId?: string | null };

async function figures<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(`Couldn't load the figures (${name}): ${error.message}`);
  return data as T;
}

export const getTrainingReport = (agencyId: string, scope: Scope = {}) =>
  figures<TrainingReport>("training_report", { p_agency_id: agencyId, p_cohort_id: scope.cohortId ?? null, p_user_id: scope.userId ?? null });

/** Cheaper than the report: where everyone stands, with their average. */
export const getTrainingStatus = (agencyId: string, scope: Scope = {}) =>
  figures<TrainingStatus>("training_status", { p_agency_id: agencyId, p_cohort_id: scope.cohortId ?? null, p_user_id: scope.userId ?? null });

export type ReviewSpeed = { user_id: string; approved: number; returned: number; median_hours: number };
export const getReviewSpeed = (agencyId: string) => figures<ReviewSpeed[]>("review_speed", { p_agency_id: agencyId });

/** Null: the platform's own work on the shared library. */
export const getAiUsage = (agencyId: string | null) => figures<AiUsageReport>("ai_usage_report", { p_agency_id: agencyId });

export async function listObjectives(agencyId: string): Promise<Objective[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("objectives").select("id, code, title, category_id").eq("agency_id", agencyId).is("archived_at", null).order("sort_order").order("code").limit(1000);
  return (data ?? []) as Objective[];
}

export type CohortName = { id: string; name: string };
export async function listCohorts(agencyId: string): Promise<CohortName[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("cohorts").select("id, name").eq("agency_id", agencyId).order("starts_on", { ascending: false, nullsFirst: false }).order("name").limit(500);
  return (data ?? []) as CohortName[];
}

export type Trainee = { id: string; name: string; email: string; badge: string | null; cohort: string | null };
/** Trainees by id. Which ones the viewer follows comes with the figures. */
export async function listTrainees(agencyId: string): Promise<Map<string, Trainee>> {
  const supabase = await createClient();
  type Row = { user_id: string; badge_number: string | null; cohort: { name: string } | null; profile: { full_name: string; email: string } | null };
  const rows = await fetchAll<Row>(
    (from, to) =>
      supabase
        .from("memberships")
        .select("user_id, badge_number, cohort:cohorts(name), profile:profiles(full_name, email)")
        .eq("agency_id", agencyId)
        .eq("role", "trainee")
        .neq("status", "disabled")
        .order("user_id")
        .range(from, to) as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>,
  );
  return new Map(rows.map((r) => [r.user_id, { id: r.user_id, name: r.profile?.full_name || r.profile?.email || "Trainee", email: r.profile?.email ?? "", badge: r.badge_number, cohort: r.cohort?.name ?? null }]));
}

/** Published lessons with the objectives they teach. */
export async function listTeaching(agencyId: string): Promise<{ id: string; title: string; module: string; objectiveIds: string[] }[]> {
  const supabase = await createClient();
  const [open, lessons, modules, links] = await Promise.all([
    publishedLessonIds(agencyId),
    listLessons(agencyId),
    listModules(agencyId),
    fetchAll<{ lesson_id: string; objective_id: string }>((from, to) => supabase.from("lesson_objectives").select("lesson_id, objective_id").eq("agency_id", agencyId).order("lesson_id").order("objective_id").range(from, to)),
  ]);
  const titles = new Map(modules.map((m) => [m.id, m.title]));
  return lessons.filter((l) => open.has(l.id)).map((l) => ({ id: l.id, title: l.title, module: titles.get(l.module_id) ?? "", objectiveIds: links.filter((x) => x.lesson_id === l.id).map((x) => x.objective_id) }));
}

/** Lessons reviewers asked someone to go back to, the latest first, unless they've finished them since. */
export async function lessonsAskedFor(agencyId: string, userId: string): Promise<LessonToReview[]> {
  const supabase = await createClient();
  const [{ data }, { data: done }, open] = await Promise.all([
    supabase
      .from("submission_lessons")
      .select("lesson_id, reason, created_at, submission:submissions!inner(user_id), lesson:lessons!inner(title, module:modules!inner(title))")
      .eq("agency_id", agencyId)
      .eq("submission.user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.from("lesson_progress").select("lesson_id, completed_at").eq("agency_id", agencyId).eq("user_id", userId).limit(1000),
    publishedLessonIds(agencyId),
  ]);
  const finished = new Map((done ?? []).map((d) => [d.lesson_id as string, d.completed_at as string]));
  const rows = (data ?? []) as unknown as { lesson_id: string; reason: string; created_at: string; lesson: { title: string; module: { title: string } } }[];
  const out = new Map<string, LessonToReview>();
  for (const r of rows) {
    if (out.has(r.lesson_id) || !open.has(r.lesson_id) || (finished.get(r.lesson_id) ?? "") > r.created_at) continue;
    out.set(r.lesson_id, { id: r.lesson_id, title: r.lesson.title, module: r.lesson.module.title, reason: r.reason || "Your reviewer asked you to go back to this" });
  }
  return [...out.values()];
}
