// What a trainee should do next, in order. Pure, so it can be unit-tested.

import type { AssignedWork } from "@/lib/scenarios/assignments";
import type { ModuleOverview } from "@/lib/learn/store";

export type NextStep = {
  key: string;
  /** Under the agency's address. */
  path: string;
  title: string;
  note: string;
  /** When it's due, or when the clock runs out. */
  at: string | null;
  late: boolean;
  action: string;
};

const passed = (iso: string | null, now: number) => iso !== null && Date.parse(iso) <= now;

/**
 * Work that came back first, then tests that are open, then assignments by date, then the next lesson. An assignment
 * that hasn't opened yet isn't anything to do.
 */
export function nextSteps(assigned: Pick<AssignedWork, "assignment" | "lessons" | "scenarios">[], modules: Pick<ModuleOverview, "module" | "lessons" | "waitingFor">[], completed: ReadonlySet<string>, now: number): NextStep[] {
  const returned: NextStep[] = [];
  const open: NextStep[] = [];
  const due: NextStep[] = [];
  for (const { assignment: a, lessons, scenarios } of assigned) {
    for (const { scenario, attempts } of scenarios) {
      const current = attempts.find((x) => x.status === "in_progress");
      if (!current) continue;
      const step = { key: current.id, path: `/test/work/${current.id}`, title: scenario.title };
      if (current.returned_at) returned.push({ ...step, note: "Your reviewer sent it back for changes", at: null, late: false, action: "See what to change" });
      else open.push({ ...step, note: passed(current.deadline_at, now) ? "Time's up" : "You've started this test", at: passed(current.deadline_at, now) ? null : current.deadline_at, late: passed(current.deadline_at, now), action: passed(current.deadline_at, now) ? "Hand it in" : "Continue" });
    }
    if (a.opens_at && !passed(a.opens_at, now)) continue;
    const lessonsLeft = lessons.filter((l) => !l.done).length;
    const testsLeft = scenarios.filter((s) => s.scenario.current_version_id && !s.scenario.archived_at && s.attempts.length === 0).length;
    if (!lessonsLeft && !testsLeft) continue;
    const left = [lessonsLeft && `${lessonsLeft} ${lessonsLeft === 1 ? "lesson" : "lessons"}`, testsLeft && `${testsLeft} ${testsLeft === 1 ? "scenario" : "scenarios"}`].filter(Boolean).join(" and ");
    due.push({ key: a.id, path: `/test#a-${a.id}`, title: a.title, note: `${left} to do`, at: a.due_at, late: passed(a.due_at, now), action: "Open assignment" });
  }
  due.sort((x, y) => (x.at ?? "9").localeCompare(y.at ?? "9"));
  const steps = [...returned, ...open, ...due];
  const next = modules.filter((m) => !m.waitingFor.length).flatMap((m) => m.lessons.filter((l) => !completed.has(l.id)).map((l) => ({ m, l })))[0];
  if (next) steps.push({ key: next.l.id, path: `/learn/lessons/${next.l.id}`, title: next.l.title, note: `Next lesson in ${next.m.module.title}`, at: null, late: false, action: "Start" });
  return steps;
}
