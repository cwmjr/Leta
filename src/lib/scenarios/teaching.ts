import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { asBlocks, type Scenario } from "./content";
import type { TeachingLesson, TestedObjective } from "./remedy";

/**
 * What a scenario tests, and the published lessons that teach the same things. Read with the server's own key,
 * because trainees can't see what a scenario tests. Callers must have checked that the person may see the
 * scenario's answers.
 */
export async function loadTeaching(agencyId: string, scenarioId: string, scenario: Scenario): Promise<{ objectives: TestedObjective[]; lessons: TeachingLesson[] }> {
  const admin = createAdminClient();
  const { blocks } = asBlocks(scenario);
  const ids = (pick: (b: (typeof blocks)[number]) => string | null) => [...new Set(blocks.map(pick).filter((x): x is string => !!x && /^[0-9a-f-]{36}$/i.test(x)))];
  const uses = [
    ["law_section_id", ids((b) => (b.type === "authority" && b.kind === "law" ? b.sourceId : null))],
    ["case_id", ids((b) => (b.type === "authority" && b.kind === "case" ? b.sourceId : null))],
    ["form_id", ids((b) => (b.type === "form_practice" ? b.formId : null))],
    ["procedure_id", ids((b) => (b.type === "procedure" ? b.procedureId : null))],
  ] as const;
  const filter = uses.flatMap(([column, list]) => (list.length ? [`${column}.in.(${list.join(",")})`] : [])).join(",");

  const [tested, open] = await Promise.all([
    admin.from("scenario_objectives").select("objective:objectives!inner(id, code, title, kind, archived_at)").eq("agency_id", agencyId).eq("scenario_id", scenarioId).limit(200),
    admin.from("lessons").select("id, title, current_version_id, module:modules!inner(title, status)").eq("agency_id", agencyId).is("archived_at", null).not("current_version_id", "is", null).eq("module.status", "published").limit(1000),
  ]);
  const objectives = ((tested.data ?? []) as unknown as { objective: TestedObjective & { archived_at: string | null } }[]).filter((o) => !o.objective.archived_at).map(({ objective: { id, code, title, kind } }) => ({ id, code, title, kind }));
  const lessons = (open.data ?? []) as unknown as { id: string; title: string; current_version_id: string; module: { title: string } }[];
  if (!lessons.length) return { objectives, lessons: [] };

  type Source = { version_id: string; label: string; law_section_id: string | null; case_id: string | null; form_id: string | null; procedure_id: string | null };
  const [sources, teaches] = await Promise.all([
    filter ? admin.from("lesson_sources").select("version_id, label, law_section_id, case_id, form_id, procedure_id").eq("agency_id", agencyId).or(filter).limit(1000) : { data: [] },
    objectives.length ? admin.from("lesson_objectives").select("lesson_id, objective_id").eq("agency_id", agencyId).in("objective_id", objectives.map((o) => o.id)).limit(1000) : { data: [] },
  ]);
  return {
    objectives,
    lessons: lessons
      .map((l): TeachingLesson => {
        const covers = new Map(
          ((sources.data ?? []) as Source[]).filter((s) => s.version_id === l.current_version_id).map((s) => {
            const id = s.law_section_id ?? s.case_id ?? s.form_id ?? s.procedure_id ?? "";
            return [id, { id, label: s.label }];
          }),
        );
        return { id: l.id, title: l.title, module: l.module.title, covers: [...covers.values()], objectiveIds: ((teaches.data ?? []) as { lesson_id: string; objective_id: string }[]).filter((t) => t.lesson_id === l.id).map((t) => t.objective_id) };
      })
      .filter((l) => l.covers.length || l.objectiveIds.length),
  };
}
