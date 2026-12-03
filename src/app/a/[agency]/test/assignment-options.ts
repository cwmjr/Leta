import "server-only";
import { byCategory, listCategoryNames, listLessons, listModules } from "@/lib/learn/store";
import { assignableTrainees, listScenarios } from "@/lib/scenarios/store";
import { createClient } from "@/lib/supabase/server";
import type { AgencyContext } from "@/lib/tenant/guards";
import type { AssignmentOptions } from "./assignment-form";

/** What can be assigned, and to whom, for the assignment form. */
export async function assignmentOptions({ agency, membership, user }: AgencyContext, keep: { scenarioIds: string[]; moduleIds: string[] } = { scenarioIds: [], moduleIds: [] }): Promise<AssignmentOptions> {
  const supabase = await createClient();
  const [scenarios, categories, modules, lessons, trainees, { data: cohorts }] = await Promise.all([
    listScenarios(agency.id),
    listCategoryNames(agency.id),
    listModules(agency.id),
    listLessons(agency.id),
    assignableTrainees(agency.id, { userId: user.id, isAdmin: membership.role === "admin" }),
    supabase.from("cohorts").select("id, name").eq("agency_id", agency.id).order("name").limit(200),
  ]);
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
    trainees,
    cohorts: (cohorts ?? []) as { id: string; name: string }[],
  };
}
