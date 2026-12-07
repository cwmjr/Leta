import "server-only";
import { courseLessons } from "@/lib/learn/courses";
import { byCategory, listCategoryNames, listCourseItems, listCourses, listLessons, listModules } from "@/lib/learn/store";
import { assignableTrainees, listScenarios } from "@/lib/scenarios/store";
import { createClient } from "@/lib/supabase/server";
import type { AgencyContext } from "@/lib/tenant/guards";
import type { AssignmentOptions } from "./assignment-form";

/** What can be assigned, and to whom, for the assignment form. */
export async function assignmentOptions({ agency, membership, user }: AgencyContext, keep: { scenarioIds: string[]; moduleIds: string[]; courseIds: string[] } = { scenarioIds: [], moduleIds: [], courseIds: [] }): Promise<AssignmentOptions> {
  const supabase = await createClient();
  const [scenarios, categories, modules, lessons, trainees, { data: cohorts }, courses, courseItems] = await Promise.all([
    listScenarios(agency.id),
    listCategoryNames(agency.id),
    listModules(agency.id),
    listLessons(agency.id),
    assignableTrainees(agency.id, { userId: user.id, isAdmin: membership.role === "admin" }),
    supabase.from("cohorts").select("id, name").eq("agency_id", agency.id).order("name").limit(200),
    listCourses(agency.id),
    listCourseItems(agency.id),
  ]);
  // What trainees can open: published modules' published lessons.
  const open = modules.filter((m) => m.status === "published").map((module) => ({ module, lessons: lessons.filter((l) => l.module_id === module.id && l.current_version_id && !l.archived_at) }));
  const ready = scenarios.filter((s) => (s.current_version_id && !s.archived_at) || keep.scenarioIds.includes(s.id));
  return {
    categories: byCategory(ready, (s) => s.category_id, categories).map((c) => ({
      id: c.id,
      name: c.id ? c.name : "Scenarios without a category",
      scenarios: c.items.map((s) => ({ id: s.id, title: s.title, difficulty: s.difficulty, practice: s.pool === "practice" })),
    })),
    modules: modules
      .filter((m) => m.status === "published" || keep.moduleIds.includes(m.id))
      .map((m) => ({ id: m.id, title: m.title, lessons: lessons.filter((l) => l.module_id === m.id && l.current_version_id && !l.archived_at).length }))
      .filter((m) => m.lessons > 0 || keep.moduleIds.includes(m.id)),
    courses: courses
      .filter((c) => !c.archived_at || keep.courseIds.includes(c.id))
      .map((c) => ({ id: c.id, title: c.title, lessons: courseLessons(c.id, courseItems, open).length }))
      .filter((c) => c.lessons > 0 || keep.courseIds.includes(c.id)),
    trainees,
    cohorts: (cohorts ?? []) as { id: string; name: string }[],
  };
}
