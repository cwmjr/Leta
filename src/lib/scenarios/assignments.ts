import "server-only";
import { memberModules } from "@/lib/learn/store";
import type { Assignment, ScenarioRow } from "./types";
import { listAssignmentItems, listAssignments, listScenarios, listSubmissions, type AssignmentItem, type SubmissionSummary } from "./store";

// What's assigned to a trainee and how far they are. Reads as the signed-in user.

export type AssignedLesson = { id: string; title: string; done: boolean };
export type AssignedScenario = {
  scenario: ScenarioRow;
  /** Newest first. */
  attempts: SubmissionSummary[];
};
export type AssignedWork = { assignment: Assignment; lessons: AssignedLesson[]; scenarios: AssignedScenario[] };

/** The lessons behind an assignment's modules and single lessons, each once. */
export function lessonsIn(items: AssignmentItem[], modules: { module: { id: string }; lessons: { id: string; title: string }[] }[], done: ReadonlySet<string>): AssignedLesson[] {
  const out = new Map<string, AssignedLesson>();
  for (const i of items) {
    const found = i.module_id ? (modules.find((m) => m.module.id === i.module_id)?.lessons ?? []) : i.lesson_id ? modules.flatMap((m) => m.lessons).filter((l) => l.id === i.lesson_id) : [];
    for (const l of found) out.set(l.id, { id: l.id, title: l.title, done: done.has(l.id) });
  }
  return [...out.values()];
}

/** A trainee's assignments and the practice scenarios anyone may try, with their own attempts. */
export async function myWork(agencyId: string, userId: string): Promise<{ assigned: AssignedWork[]; practice: AssignedScenario[] }> {
  const [assignments, items, scenarios, learn, submissions] = await Promise.all([listAssignments(agencyId), listAssignmentItems(agencyId), listScenarios(agencyId), memberModules(agencyId, userId), listSubmissions(agencyId, { userId })]);
  const byId = new Map(scenarios.map((s) => [s.id, s]));
  const attempts = (scenarioId: string, assignmentId: string | null) => submissions.filter((s) => s.scenario_id === scenarioId && s.assignment_id === assignmentId);
  const assigned = assignments.map((assignment): AssignedWork => {
    const own = items.filter((i) => i.assignment_id === assignment.id);
    return {
      assignment,
      lessons: lessonsIn(own, learn.modules, learn.completed),
      scenarios: own.flatMap((i) => {
        const scenario = i.scenario_id ? byId.get(i.scenario_id) : undefined;
        if (!scenario) return [];
        const tries = attempts(scenario.id, assignment.id);
        // One that was taken away again only shows if they've worked on it.
        return (scenario.current_version_id && !scenario.archived_at) || tries.length ? [{ scenario, attempts: tries }] : [];
      }),
    };
  });
  // Soonest first; work without a date comes last.
  assigned.sort((a, b) => (a.assignment.due_at ?? "9").localeCompare(b.assignment.due_at ?? "9"));
  return {
    assigned,
    practice: scenarios.filter((s) => s.pool === "practice" && s.current_version_id && !s.archived_at).map((scenario) => ({ scenario, attempts: attempts(scenario.id, null) })),
  };
}
