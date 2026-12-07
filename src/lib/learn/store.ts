import "server-only";
import { notFound } from "next/navigation";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { Agency, MemberRole } from "@/lib/types";
import { requiredBlocks, type Block, type LessonKeys } from "./blocks";
import type { AttemptResult, Course, CourseItem, LearnModule, Lesson, LessonSource, LessonVersion, SavedAttempt } from "./types";

// Reads for the Learn half. They run as the signed-in user: trainees only get what's published, and
// staff get drafts too.

const MODULE_COLUMNS = "id, agency_id, category_id, title, description, sort_order, status, ai_generated, published_at";
const LESSON_COLUMNS = "id, agency_id, module_id, title, summary, brief, sort_order, current_version_id, archived_at";
const COURSE_COLUMNS = "id, agency_id, title, description, archived_at, created_at";
const VERSION_COLUMNS = "id, lesson_id, version_no, status, blocks, ai_generated, published_at, updated_at";
const SOURCE_COLUMNS = "kind, ref, label, excerpt, law_section_id, case_id, document_id, form_id, procedure_id, body_hash";

export const isUuid = (s: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);

/** Admins can always publish; FTOs when the agency allows it. The database checks the same thing. */
export const mayPublish = (agency: Pick<Agency, "settings">, role: MemberRole) => role === "admin" || (role === "fto" && agency.settings.fto_can_publish === true);

const byOrder = (a: { sort_order: number; title: string }, b: { sort_order: number; title: string }) => a.sort_order - b.sort_order || a.title.localeCompare(b.title);

export async function listModules(agencyId: string): Promise<LearnModule[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("modules").select(MODULE_COLUMNS).eq("agency_id", agencyId).limit(1000);
  if (error) throw new Error(`Couldn't load modules: ${error.message}`);
  return ((data ?? []) as LearnModule[]).sort(byOrder);
}

export async function getModule(agencyId: string, id: string): Promise<LearnModule> {
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("modules").select(MODULE_COLUMNS).eq("agency_id", agencyId).eq("id", id).maybeSingle();
  if (!data) notFound();
  return data as LearnModule;
}

export async function listCourses(agencyId: string): Promise<Course[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("courses").select(COURSE_COLUMNS).eq("agency_id", agencyId).limit(1000);
  if (error) throw new Error(`Couldn't load courses: ${error.message}`);
  return ((data ?? []) as Course[]).sort((a, b) => a.title.localeCompare(b.title));
}

export async function getCourse(agencyId: string, id: string): Promise<Course> {
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("courses").select(COURSE_COLUMNS).eq("agency_id", agencyId).eq("id", id).maybeSingle();
  if (!data) notFound();
  return data as Course;
}

/** The modules and lessons in every course, or in one, in order. */
export async function listCourseItems(agencyId: string, courseId?: string): Promise<CourseItem[]> {
  const supabase = await createClient();
  const rows = await fetchAll<CourseItem>((from, to) => {
    const query = supabase.from("course_items").select("id, course_id, module_id, lesson_id, sort_order").eq("agency_id", agencyId);
    return (courseId ? query.eq("course_id", courseId) : query).order("id").range(from, to);
  });
  return rows.sort((a, b) => a.sort_order - b.sort_order);
}

export async function listLessons(agencyId: string, moduleId?: string): Promise<Lesson[]> {
  const supabase = await createClient();
  const rows = await fetchAll<Lesson>((from, to) => {
    const query = supabase.from("lessons").select(LESSON_COLUMNS).eq("agency_id", agencyId);
    return (moduleId ? query.eq("module_id", moduleId) : query).order("id").range(from, to);
  });
  return rows.sort(byOrder);
}

export async function getLesson(agencyId: string, id: string): Promise<Lesson> {
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("lessons").select(LESSON_COLUMNS).eq("agency_id", agencyId).eq("id", id).maybeSingle();
  if (!data) notFound();
  return data as Lesson;
}

export async function getVersion(agencyId: string, versionId: string): Promise<LessonVersion | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("lesson_versions").select(VERSION_COLUMNS).eq("agency_id", agencyId).eq("id", versionId).maybeSingle();
  return data as LessonVersion | null;
}

/** A lesson's draft, if it has one (staff only). */
export async function getDraft(agencyId: string, lessonId: string): Promise<LessonVersion | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("lesson_versions")
    .select(VERSION_COLUMNS)
    .eq("agency_id", agencyId)
    .eq("lesson_id", lessonId)
    .eq("status", "draft")
    .maybeSingle();
  return data as LessonVersion | null;
}

/** Every draft in the agency, or of some of its lessons, by lesson id (staff only). */
export async function listDrafts(agencyId: string, lessonIds?: string[]): Promise<Map<string, LessonVersion>> {
  if (lessonIds && !lessonIds.length) return new Map();
  const supabase = await createClient();
  const rows = await fetchAll<LessonVersion>((from, to) => {
    const query = supabase.from("lesson_versions").select(VERSION_COLUMNS).eq("agency_id", agencyId).eq("status", "draft");
    return (lessonIds ? query.in("lesson_id", lessonIds) : query).order("id").range(from, to);
  });
  return new Map(rows.map((v) => [v.lesson_id, v]));
}

/** The answers for a version and the AI writer's notes for reviewers, as staff. Trainees get nothing. */
export async function getStaffKeys(agencyId: string, versionId: string): Promise<{ keys: LessonKeys; reviewNotes: string[] }> {
  const supabase = await createClient();
  const { data } = await supabase.from("lesson_keys").select("keys, review_notes").eq("agency_id", agencyId).eq("version_id", versionId).maybeSingle();
  return { keys: (data?.keys ?? {}) as LessonKeys, reviewNotes: (data?.review_notes ?? []) as string[] };
}

export async function listSources(agencyId: string, versionId: string): Promise<LessonSource[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("lesson_sources").select(SOURCE_COLUMNS).eq("agency_id", agencyId).eq("version_id", versionId).limit(500);
  return (data ?? []) as LessonSource[];
}

/**
 * Published lessons that cite or show each statute and case, by the statute's or case's id. Only
 * lessons trainees can open count.
 */
export async function lessonsByLaw(agencyId: string): Promise<Map<string, string[]>> {
  const supabase = await createClient();
  const open = await publishedLessonIds(agencyId);
  const rows = await fetchAll<{ law_section_id: string | null; case_id: string | null; version: { lesson: { id: string; title: string } } }>((from, to) =>
    supabase
      .from("lesson_sources")
      .select("law_section_id, case_id, version:lesson_versions!inner(status, lesson:lessons!lesson_versions_agency_id_lesson_id_fkey!inner(id, title))")
      .eq("agency_id", agencyId)
      .eq("version.status", "published")
      .in("kind", ["law", "case"])
      .order("id")
      .range(from, to) as unknown as PromiseLike<{ data: { law_section_id: string | null; case_id: string | null; version: { lesson: { id: string; title: string } } }[] | null; error: { message: string } | null }>,
  );
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const id = r.law_section_id ?? r.case_id;
    if (id && open.has(r.version.lesson.id)) out.set(id, [...new Set([...(out.get(id) ?? []), r.version.lesson.title])]);
  }
  return out;
}

/** module id -> ids of the modules it requires. */
export async function listPrerequisites(agencyId: string): Promise<Map<string, string[]>> {
  const supabase = await createClient();
  const { data } = await supabase.from("module_prerequisites").select("module_id, requires_module_id").eq("agency_id", agencyId).limit(1000);
  const out = new Map<string, string[]>();
  for (const p of data ?? []) out.set(p.module_id, [...(out.get(p.module_id) ?? []), p.requires_module_id]);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------------------------
/** Lessons a member has finished, and ones they've started. */
export async function memberProgress(agencyId: string, userId: string): Promise<{ completed: Set<string>; started: Set<string> }> {
  const supabase = await createClient();
  const [done, tried] = await Promise.all([
    fetchAll<{ lesson_id: string }>((from, to) =>
      supabase.from("lesson_progress").select("lesson_id").eq("agency_id", agencyId).eq("user_id", userId).order("lesson_id").range(from, to),
    ),
    fetchAll<{ lesson_id: string }>((from, to) =>
      supabase.from("lesson_attempts").select("lesson_id").eq("agency_id", agencyId).eq("user_id", userId).order("id").range(from, to),
    ),
  ]);
  return { completed: new Set(done.map((d) => d.lesson_id)), started: new Set(tried.map((t) => t.lesson_id)) };
}

/** The member's latest attempt at each block of a lesson, and which blocks they've passed at any time. */
export async function lessonAttempts(agencyId: string, userId: string, lessonId: string): Promise<{ latest: Record<string, SavedAttempt>; passed: Set<string> }> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("lesson_attempts")
    .select("block_id, response, result, passed")
    .eq("agency_id", agencyId)
    .eq("user_id", userId)
    .eq("lesson_id", lessonId)
    .order("created_at", { ascending: false })
    .limit(500);
  const latest: Record<string, SavedAttempt> = {};
  const passed = new Set<string>();
  for (const a of (data ?? []) as { block_id: string; response: unknown; result: AttemptResult; passed: boolean }[]) {
    latest[a.block_id] ??= { response: a.response, result: a.result, passed: a.passed };
    if (a.passed) passed.add(a.block_id);
  }
  return { latest, passed };
}

export const blocksLeft = (blocks: Block[], passed: ReadonlySet<string>) => requiredBlocks(blocks).filter((b) => !passed.has(b.id));

/** Every lesson trainees can open, whether or not they've reached it yet. */
export async function publishedLessonIds(agencyId: string): Promise<Set<string>> {
  const [modules, lessons] = await Promise.all([listModules(agencyId), listLessons(agencyId)]);
  const published = new Set(modules.filter((m) => m.status === "published").map((m) => m.id));
  return new Set(lessons.filter((l) => l.current_version_id && !l.archived_at && published.has(l.module_id)).map((l) => l.id));
}

export type ModuleOverview = {
  module: LearnModule;
  lessons: Lesson[];
  completed: number;
  /** Modules to finish first that this member hasn't. */
  waitingFor: LearnModule[];
};

/** Published modules with a member's progress through them. Modules without lessons yet are left out. */
export async function memberModules(agencyId: string, userId: string): Promise<{ modules: ModuleOverview[]; completed: Set<string>; started: Set<string> }> {
  const [modules, lessons, prerequisites, progress] = await Promise.all([listModules(agencyId), listLessons(agencyId), listPrerequisites(agencyId), memberProgress(agencyId, userId)]);
  const published = modules.filter((m) => m.status === "published");
  const open = lessons.filter((l) => l.current_version_id && !l.archived_at);
  const overview = published
    .map((module) => {
      const own = open.filter((l) => l.module_id === module.id);
      return { module, lessons: own, completed: own.filter((l) => progress.completed.has(l.id)).length };
    })
    .filter((m) => m.lessons.length > 0);
  const finished = new Set(overview.filter((m) => m.completed === m.lessons.length).map((m) => m.module.id));
  const byId = new Map(overview.map((m) => [m.module.id, m.module]));
  return {
    ...progress,
    modules: overview.map((m) => ({
      ...m,
      // A prerequisite that's been unpublished or emptied no longer holds anyone up.
      waitingFor: (prerequisites.get(m.module.id) ?? []).filter((id) => !finished.has(id)).flatMap((id) => byId.get(id) ?? []),
    })),
  };
}

/** What each lesson teaches, by lesson id. */
export async function lessonObjectives(agencyId: string, lessonIds: string[]): Promise<Map<string, { id: string; code: string; title: string }[]>> {
  const out = new Map<string, { id: string; code: string; title: string }[]>();
  if (!lessonIds.length) return out;
  const supabase = await createClient();
  const { data } = await supabase
    .from("lesson_objectives")
    .select("lesson_id, objective:objectives!inner(id, code, title)")
    .eq("agency_id", agencyId)
    .in("lesson_id", lessonIds)
    .limit(1000);
  for (const r of (data ?? []) as unknown as { lesson_id: string; objective: { id: string; code: string; title: string } }[]) {
    out.set(r.lesson_id, [...(out.get(r.lesson_id) ?? []), r.objective]);
  }
  for (const list of out.values()) list.sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }) || a.title.localeCompare(b.title));
  return out;
}

/** The blocks of several versions, by version id, for showing what's in them and how long they take. */
export async function versionBlocks(agencyId: string, versionIds: string[]): Promise<Map<string, Block[]>> {
  if (!versionIds.length) return new Map();
  const supabase = await createClient();
  const { data } = await supabase.from("lesson_versions").select("id, blocks").eq("agency_id", agencyId).in("id", versionIds).limit(1000);
  return new Map(((data ?? []) as { id: string; blocks: Block[] }[]).map((v) => [v.id, v.blocks]));
}

export type DemoModuleSummary = { id: string; title: string; description: string; lessons: number };

/** The demo agency's published modules, which staff of any agency can copy. */
export async function listDemoModules(): Promise<DemoModuleSummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_demo_modules");
  if (error) console.error("Couldn't list the demo modules", error.message);
  return (data ?? []) as DemoModuleSummary[];
}

export type CategoryName = { id: string; name: string };

/** The agency's categories in their own order. */
export async function listCategoryNames(agencyId: string): Promise<CategoryName[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("categories").select("id, name").eq("agency_id", agencyId).is("archived_at", null).order("sort_order").order("name").limit(500);
  return (data ?? []) as CategoryName[];
}

/** Groups things by category, in the categories' order, with anything uncategorized last. */
export function byCategory<T>(items: T[], categoryOf: (item: T) => string | null, categories: CategoryName[]): { id: string; name: string; items: T[] }[] {
  const known = new Set(categories.map((c) => c.id));
  const groups = [...categories, { id: "", name: "Other" }].map((c) => ({
    ...c,
    items: items.filter((i) => {
      const id = categoryOf(i);
      return c.id ? id === c.id : !id || !known.has(id);
    }),
  }));
  return groups.filter((g) => g.items.length > 0);
}
