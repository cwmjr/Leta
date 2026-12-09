import "server-only";
import { notFound } from "next/navigation";
import { isUuid } from "@/lib/learn/store";
import type { LessonSource } from "@/lib/learn/types";
import type { RuleForMatching } from "@/lib/policy/rules";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { hasPassed } from "@/lib/time";
import { readContent, readKeys, type ScenarioKeys, type TaskType } from "./content";
import type { Assignment, Grade, ReportType, Review, ReviewLesson, ScenarioPlan, ScenarioRow, ScenarioVersion, ScoreRow, Submission, SubmissionComment, VideoAsset } from "./types";
import { readWork, type Work } from "./work";

type Db = Awaited<ReturnType<typeof createClient>>;

// Reads for the Test half. They run as the signed-in user: trainees get titles of what's theirs to do, facts
// once they've started, and their own work. Staff get the rest.

const SCENARIO_COLUMNS = "id, agency_id, category_id, title, pool, difficulty, current_version_id, archived_at";
const VERSION_COLUMNS = "id, scenario_id, version_no, status, content, video_id, ai_generated, published_at, updated_at";
const SOURCE_COLUMNS = "kind, ref, label, excerpt, law_section_id, case_id, document_id, form_id, procedure_id, body_hash";
const VIDEO_COLUMNS = "id, title, description, storage_path, file_name, mime_type, size_bytes, duration_seconds, attested_at, ai_processing_allowed, delete_after, created_at";
export const ASSIGNMENT_COLUMNS =
  "id, agency_id, title, instructions, forms_mode, library_open, tutor_allowed, time_limit_minutes, max_attempts, results, lessons_first, opens_at, due_at, archived_at, created_by, created_at";

const byTitle = (a: { title: string }, b: { title: string }) => a.title.localeCompare(b.title, "en", { numeric: true });
const version = (row: unknown): ScenarioVersion => ({ ...(row as ScenarioVersion), content: readContent((row as ScenarioVersion).content) });

export async function listScenarios(agencyId: string): Promise<ScenarioRow[]> {
  const supabase = await createClient();
  const rows = await fetchAll<ScenarioRow>((from, to) => supabase.from("scenarios").select(SCENARIO_COLUMNS).eq("agency_id", agencyId).order("id").range(from, to));
  return rows.sort(byTitle);
}

export async function getScenario(agencyId: string, id: string): Promise<ScenarioRow> {
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("scenarios").select(SCENARIO_COLUMNS).eq("agency_id", agencyId).eq("id", id).maybeSingle();
  if (!data) notFound();
  return data as ScenarioRow;
}

const NO_PLAN: ScenarioPlan = { brief: "", tasks: ["report", "forms"], report_type_id: null };

export async function getPlan(agencyId: string, scenarioId: string): Promise<ScenarioPlan> {
  const supabase = await createClient();
  const { data } = await supabase.from("scenario_plans").select("brief, tasks, report_type_id").eq("agency_id", agencyId).eq("scenario_id", scenarioId).maybeSingle();
  return data ? { ...data, tasks: data.tasks as TaskType[] } : NO_PLAN;
}

export async function getScenarioVersion(agencyId: string, versionId: string): Promise<ScenarioVersion | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("scenario_versions").select(VERSION_COLUMNS).eq("agency_id", agencyId).eq("id", versionId).maybeSingle();
  return data && version(data);
}

export async function getScenarioDraft(agencyId: string, scenarioId: string): Promise<ScenarioVersion | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("scenario_versions").select(VERSION_COLUMNS).eq("agency_id", agencyId).eq("scenario_id", scenarioId).eq("status", "draft").maybeSingle();
  return data && version(data);
}

/** How many tasks each scenario's draft has, by scenario id (staff only). */
export async function listScenarioDrafts(agencyId: string): Promise<Map<string, number>> {
  const supabase = await createClient();
  const rows = await fetchAll<{ scenario_id: string; tasks: unknown }>((from, to) =>
    supabase.from("scenario_versions").select("scenario_id, tasks:content->tasks").eq("agency_id", agencyId).eq("status", "draft").order("id").range(from, to),
  );
  return new Map(rows.map((r) => [r.scenario_id, Array.isArray(r.tasks) ? r.tasks.length : 0]));
}

/** A version's answers and the AI writer's notes, as staff. Trainees get nothing. */
export async function getScenarioKeys(agencyId: string, versionId: string): Promise<{ keys: ScenarioKeys; reviewNotes: string[] }> {
  const supabase = await createClient();
  const { data } = await supabase.from("scenario_keys").select("keys, review_notes").eq("agency_id", agencyId).eq("version_id", versionId).maybeSingle();
  return { keys: readKeys(data?.keys), reviewNotes: (data?.review_notes ?? []) as string[] };
}

export async function listScenarioSources(agencyId: string, versionId: string): Promise<LessonSource[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("scenario_sources").select(SOURCE_COLUMNS).eq("agency_id", agencyId).eq("version_id", versionId).limit(500);
  return (data ?? []) as LessonSource[];
}

/** Ids linked to each scenario, by scenario id (staff only). */
async function links(table: "scenario_events" | "scenario_objectives", column: "event_tag_id" | "objective_id", agencyId: string, scenarioId?: string): Promise<Map<string, string[]>> {
  const supabase = await createClient();
  const rows = await fetchAll<Record<string, string>>((from, to) => {
    const query = supabase.from(table).select(`scenario_id, ${column}`).eq("agency_id", agencyId);
    return (scenarioId ? query.eq("scenario_id", scenarioId) : query).order("scenario_id").order(column).range(from, to) as unknown as PromiseLike<{ data: Record<string, string>[] | null; error: { message: string } | null }>;
  });
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.scenario_id, [...(out.get(r.scenario_id) ?? []), r[column]]);
  return out;
}
export const scenarioEvents = (agencyId: string, scenarioId?: string) => links("scenario_events", "event_tag_id", agencyId, scenarioId);
export const scenarioObjectives = (agencyId: string, scenarioId?: string) => links("scenario_objectives", "objective_id", agencyId, scenarioId);

export async function listReportTypes(agencyId: string): Promise<ReportType[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("report_types").select("id, agency_id, name, description, sections, criteria, archived_at").eq("agency_id", agencyId).order("name").limit(200);
  return (data ?? []) as ReportType[];
}

export async function listVideos(agencyId: string): Promise<VideoAsset[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("video_assets").select(VIDEO_COLUMNS).eq("agency_id", agencyId).order("created_at", { ascending: false }).limit(1000);
  return (data ?? []) as VideoAsset[];
}

export type PolicyRuleInfo = RuleForMatching & { name: string };

export async function listPolicyRules(agencyId: string): Promise<PolicyRuleInfo[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("policy_rules")
    .select("id, name, active, policy_rule_triggers(category_id, event_tag_id), policy_rule_requirements(form_id, procedure_id)")
    .eq("agency_id", agencyId)
    .eq("active", true)
    .order("name")
    .limit(500);
  type Row = { id: string; name: string; active: boolean; policy_rule_triggers: { category_id: string | null; event_tag_id: string | null }[]; policy_rule_requirements: { form_id: string | null; procedure_id: string | null }[] };
  const present = (ids: (string | null)[]) => ids.filter((x): x is string => !!x);
  return ((data ?? []) as Row[]).map((r) => ({
    id: r.id,
    name: r.name,
    active: r.active,
    categoryIds: present(r.policy_rule_triggers.map((t) => t.category_id)),
    eventTagIds: present(r.policy_rule_triggers.map((t) => t.event_tag_id)),
    formIds: present(r.policy_rule_requirements.map((q) => q.form_id)),
    procedureIds: present(r.policy_rule_requirements.map((q) => q.procedure_id)),
  }));
}

// ---------------------------------------------------------------------------------------------
// Assignments
// ---------------------------------------------------------------------------------------------
export type AssignmentItem = { id: string; assignment_id: string; module_id: string | null; lesson_id: string | null; scenario_id: string | null; course_id: string | null; sort_order: number };

export async function listAssignments(agencyId: string, opts: { archived?: boolean } = {}): Promise<Assignment[]> {
  const supabase = await createClient();
  const query = supabase.from("assignments").select(ASSIGNMENT_COLUMNS).eq("agency_id", agencyId);
  const { data, error } = await (opts.archived ? query : query.is("archived_at", null)).order("created_at", { ascending: false }).limit(500);
  if (error) throw new Error(`Couldn't load assignments: ${error.message}`);
  return (data ?? []) as Assignment[];
}

export async function getAssignment(agencyId: string, id: string): Promise<Assignment> {
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("assignments").select(ASSIGNMENT_COLUMNS).eq("agency_id", agencyId).eq("id", id).maybeSingle();
  if (!data) notFound();
  return data as Assignment;
}

export async function listAssignmentItems(agencyId: string, assignmentId?: string): Promise<AssignmentItem[]> {
  const supabase = await createClient();
  const rows = await fetchAll<AssignmentItem>((from, to) => {
    const query = supabase.from("assignment_items").select("id, assignment_id, module_id, lesson_id, scenario_id, course_id, sort_order").eq("agency_id", agencyId);
    return (assignmentId ? query.eq("assignment_id", assignmentId) : query).order("id").range(from, to);
  });
  return rows.sort((a, b) => a.sort_order - b.sort_order);
}

/** Who has each assignment, by assignment id: everyone for admins, their own trainees for FTOs. */
export async function listRecipients(agencyId: string, assignmentId?: string): Promise<Map<string, string[]>> {
  const supabase = await createClient();
  const rows = await fetchAll<{ assignment_id: string; user_id: string }>((from, to) => {
    const query = supabase.from("assignment_recipients").select("assignment_id, user_id").eq("agency_id", agencyId);
    return (assignmentId ? query.eq("assignment_id", assignmentId) : query).order("assignment_id").order("user_id").range(from, to);
  });
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.assignment_id, [...(out.get(r.assignment_id) ?? []), r.user_id]);
  return out;
}

export type TraineeName = { id: string; name: string; cohortId: string | null };

/** The trainees someone may assign work to: everyone for admins, the ones paired with them for FTOs. */
export async function assignableTrainees(agencyId: string, viewer: { userId: string; isAdmin: boolean }): Promise<TraineeName[]> {
  const supabase = await createClient();
  let query = supabase.from("memberships").select("user_id, cohort_id, profile:profiles(full_name, email)").eq("agency_id", agencyId).eq("role", "trainee").neq("status", "disabled");
  if (!viewer.isAdmin) {
    const { data } = await supabase.from("fto_trainees").select("trainee_user_id").eq("agency_id", agencyId).eq("fto_user_id", viewer.userId);
    const own = (data ?? []).map((r) => r.trainee_user_id as string);
    if (!own.length) return [];
    query = query.in("user_id", own);
  }
  const { data } = await query.limit(1000);
  return ((data ?? []) as unknown as { user_id: string; cohort_id: string | null; profile: { full_name: string; email: string } | null }[])
    .map((m) => ({ id: m.user_id, name: m.profile?.full_name || m.profile?.email || "Trainee", cohortId: m.cohort_id }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------------------------
// Submissions
// ---------------------------------------------------------------------------------------------
const SUBMISSION_LIST = "id, agency_id, user_id, scenario_id, version_id, assignment_id, attempt_no, status, results, started_at, deadline_at, submitted_at, released_at, returned_at";
const SUBMISSION_COLUMNS = `${SUBMISSION_LIST}, forms_mode, library_open, tutor_allowed, work, work_rev`;

/** `grade` is null until the work has been scored, or for a trainee who may not see it yet. */
export type SubmissionSummary = Pick<Submission, "id" | "user_id" | "scenario_id" | "version_id" | "assignment_id" | "attempt_no" | "status" | "results" | "started_at" | "deadline_at" | "submitted_at" | "released_at" | "returned_at"> & {
  grade: { percent: number | null; waiting: number } | null;
  late: boolean;
  /** How often it was handed in. More than once when it came back for changes. */
  handIns: number;
};

export async function listSubmissions(agencyId: string, filter: { userId?: string; assignmentId?: string; scenarioId?: string } = {}): Promise<SubmissionSummary[]> {
  const supabase = await createClient();
  type GradeRow = { percent: number | null; waiting: number };
  type Row = Omit<SubmissionSummary, "grade" | "late" | "handIns"> & { submission_versions: { version_no: number; late: boolean; submission_grades: GradeRow | GradeRow[] | null }[] };
  const rows = await fetchAll<Row>((from, to) => {
    let query = supabase.from("submissions").select(`${SUBMISSION_LIST}, submission_versions(version_no, late, submission_grades(percent, waiting))`).eq("agency_id", agencyId);
    if (filter.userId) query = query.eq("user_id", filter.userId);
    if (filter.assignmentId) query = query.eq("assignment_id", filter.assignmentId);
    if (filter.scenarioId) query = query.eq("scenario_id", filter.scenarioId);
    return query.order("id").range(from, to) as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>;
  });
  return rows
    .map(({ submission_versions: versions, ...s }): SubmissionSummary => {
      const latest = [...versions].sort((a, b) => b.version_no - a.version_no)[0];
      const grade = [latest?.submission_grades ?? []].flat()[0];
      return { ...s, grade: grade ? { percent: grade.percent === null ? null : Number(grade.percent), waiting: grade.waiting } : null, late: versions.some((v) => v.late), handIns: versions.length };
    })
    .sort((a, b) => b.started_at.localeCompare(a.started_at));
}

/** One attempt, if the signed-in user may see it: it's theirs, or they supervise whoever it belongs to. */
export async function getSubmission(agencyId: string, id: string): Promise<Submission> {
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("submissions").select(SUBMISSION_COLUMNS).eq("agency_id", agencyId).eq("id", id).maybeSingle();
  if (!data) notFound();
  const row = data as unknown as Submission;
  return { ...row, work: readWork(row.work) };
}

export type HandedIn = { id: string; version_no: number; work: Work; late: boolean; submitted_at: string };

/** Everything that was handed in for an attempt, newest first: more than one when it came back for changes. */
export async function listHandedIn(agencyId: string, submissionId: string): Promise<HandedIn[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("submission_versions").select("id, version_no, responses, late, submitted_at").eq("agency_id", agencyId).eq("submission_id", submissionId).order("version_no", { ascending: false }).limit(50);
  return (data ?? []).map(({ responses, ...v }) => ({ ...v, work: readWork(responses) }));
}

/** Null: not scored yet, or not for this person to see. */
export async function getGrade(agencyId: string, handedInId: string): Promise<Grade | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("submission_grades").select("percent, waiting, feedback, graded_at").eq("agency_id", agencyId).eq("submission_version_id", handedInId).maybeSingle();
  return data && ({ ...data, percent: data.percent === null ? null : Number(data.percent) } as Grade);
}

const SCORE_COLUMNS = "task_id, item, label, sort_order, status, score, max_score, scored_by, note, suggested_score, suggested_note, suggested_by, original_status, comment, reviewed_by, reviewed_at";

/**
 * Everything that was checked, in order. Empty for a trainee who may not see it yet. With the server's own
 * client as `db`, callers must have checked who's asking, and what they may be told of it.
 */
export async function listScores(agencyId: string, handedInId: string, db?: Db): Promise<ScoreRow[]> {
  const supabase = db ?? (await createClient());
  const rows = await fetchAll<ScoreRow>((from, to) =>
    supabase.from("submission_scores").select(SCORE_COLUMNS).eq("agency_id", agencyId).eq("submission_version_id", handedInId).order("sort_order").order("id").range(from, to),
  );
  return rows.map((r) => ({ ...r, score: Number(r.score), max_score: Number(r.max_score), suggested_score: r.suggested_score === null ? null : Number(r.suggested_score) }));
}

// ---------------------------------------------------------------------------------------------
// Reviews. Trainees get these once a reviewer has decided.
// ---------------------------------------------------------------------------------------------
export const COMMENT_COLUMNS = "id, task_id, target, start_at, end_at, quote, category, body, suggested, created_by";

export async function getReview(agencyId: string, handedInId: string): Promise<Review | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("submission_reviews").select("summary, decision, decided_by, decided_at").eq("agency_id", agencyId).eq("submission_version_id", handedInId).maybeSingle();
  return data as Review | null;
}

export async function listComments(agencyId: string, handedInId: string): Promise<SubmissionComment[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("submission_comments").select(COMMENT_COLUMNS).eq("agency_id", agencyId).eq("submission_version_id", handedInId).order("created_at").order("id").limit(1000);
  return (data ?? []) as SubmissionComment[];
}

/** Lessons the trainee should go back to. One that was unpublished since is left out for them. */
export async function listReviewLessons(agencyId: string, handedInId: string): Promise<ReviewLesson[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("submission_lessons")
    .select("lesson_id, reason, lesson:lessons!inner(title, module:modules!inner(title))")
    .eq("agency_id", agencyId)
    .eq("submission_version_id", handedInId)
    .order("created_at")
    .limit(100);
  return ((data ?? []) as unknown as { lesson_id: string; reason: string; lesson: { title: string; module: { title: string } } }[]).map((l) => ({ lesson_id: l.lesson_id, reason: l.reason, title: l.lesson.title, module: l.lesson.module.title }));
}

/** Which FTOs each trainee is paired with, by trainee. */
export async function listPairings(agencyId: string): Promise<Map<string, string[]>> {
  const supabase = await createClient();
  const rows = await fetchAll<{ fto_user_id: string; trainee_user_id: string }>((from, to) =>
    supabase.from("fto_trainees").select("fto_user_id, trainee_user_id").eq("agency_id", agencyId).order("trainee_user_id").order("fto_user_id").range(from, to),
  );
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.trainee_user_id, [...(out.get(r.trainee_user_id) ?? []), r.fto_user_id]);
  return out;
}

/** What people are called, by id. Someone whose account is gone isn't in it. */
export async function peopleNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map();
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id, full_name, email").in("id", wanted);
  return new Map((data ?? []).map((p) => [p.id as string, (p.full_name || p.email) as string]));
}

/**
 * The closed-book test a member has open, if any. While it is, the law, lessons and tutor stay shut for
 * them (or only the tutor, when just that isn't allowed).
 */
export async function openTest(agencyId: string, userId: string): Promise<{ id: string; title: string; libraryClosed: boolean } | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("submissions")
    .select("id, deadline_at, library_open, tutor_allowed, scenario:scenarios!submissions_agency_id_scenario_id_fkey(title)")
    .eq("agency_id", agencyId)
    .eq("user_id", userId)
    .eq("status", "in_progress")
    .or("library_open.eq.false,tutor_allowed.eq.false")
    .limit(50);
  const open = ((data ?? []) as unknown as { id: string; deadline_at: string | null; library_open: boolean; scenario: { title: string } | null }[]).filter((s) => !hasPassed(s.deadline_at));
  const strictest = open.find((s) => !s.library_open) ?? open[0];
  return strictest ? { id: strictest.id, title: strictest.scenario?.title ?? "a test", libraryClosed: !strictest.library_open } : null;
}
