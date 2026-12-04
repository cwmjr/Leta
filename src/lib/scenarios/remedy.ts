// Which lessons go with what a trainee got wrong: the ones that cover the same statute, case, form or
// procedure, and the ones that teach an objective the scenario tests and they did poorly on. Pure, so the
// choice can follow a reviewer's scores as they change.

import type { ObjectiveKind } from "@/lib/library/types";
import { keyOf, type Scenario, type TaskType } from "./content";
import { summarize } from "./grade";
import type { ScoreRow } from "./types";

export type TestedObjective = { id: string; code: string; title: string; kind: ObjectiveKind };
export type TeachingLesson = {
  id: string;
  title: string;
  module: string;
  /** What it covers, by the id of the statute, case, form or procedure. */
  covers: { id: string; label: string }[];
  objectiveIds: string[];
};
export type SuggestedLesson = { id: string; title: string; module: string; reason: string };

/** Below this share of the points, something is worth going back to. */
const GOOD_ENOUGH = 0.8;
const MAX_SUGGESTIONS = 5;

const TESTED_BY: Record<ObjectiveKind, TaskType[]> = {
  report_writing: ["report"],
  form: ["forms"],
  procedure: ["procedure"],
  statute: ["legal"],
  case_law: ["legal"],
  policy: ["report", "forms", "procedure"],
};

/** Ids of the statutes, cases, forms and procedures behind what was missed. */
export function missedSources(scenario: Scenario, scores: ScoreRow[]): Set<string> {
  const missed = new Set<string>();
  for (const task of scenario.content.tasks) {
    for (const s of scores) {
      if (s.task_id !== task.id || s.status === "review" || s.score >= s.max_score * GOOD_ENOUGH) continue;
      const [kind, id = ""] = s.item.split(":");
      if (task.type === "legal" || kind === "form") missed.add(id);
      if (task.type === "procedure") missed.add(keyOf(scenario.keys, task).procedureId);
    }
  }
  missed.delete("");
  return missed;
}

/** Objectives tested by the tasks that went poorly. */
export function weakObjectives(scenario: Scenario, scores: ScoreRow[], objectives: TestedObjective[]): TestedObjective[] {
  const { tasks } = summarize(scenario.content.tasks, scores);
  const weak = new Set(scenario.content.tasks.filter((_, i) => tasks[i].percent !== null && tasks[i].percent! < GOOD_ENOUGH * 100).map((t) => t.type));
  return objectives.filter((o) => TESTED_BY[o.kind].some((t) => weak.has(t)));
}

/** The lessons that cover most of what was missed, best first. */
export function suggestLessons(scenario: Scenario, scores: ScoreRow[], objectives: TestedObjective[], lessons: TeachingLesson[]): SuggestedLesson[] {
  const missed = missedSources(scenario, scores);
  const weak = weakObjectives(scenario, scores, objectives);
  return lessons
    .map((lesson) => {
      const covers = lesson.covers.filter((c) => missed.has(c.id)).map((c) => c.label);
      const teaches = weak.filter((o) => lesson.objectiveIds.includes(o.id)).map((o) => [o.code, o.title].filter(Boolean).join(" "));
      return { lesson, covers, teaches, points: covers.length * 2 + teaches.length };
    })
    .filter((l) => l.points > 0)
    .sort((a, b) => b.points - a.points || a.lesson.title.localeCompare(b.lesson.title))
    .slice(0, MAX_SUGGESTIONS)
    .map(({ lesson, covers, teaches }) => ({
      id: lesson.id,
      title: lesson.title,
      module: lesson.module,
      reason: (covers.length ? `Covers ${list(covers)}` : `Teaches ${list(teaches)}`).slice(0, 400),
    }));
}

const list = (names: string[]) => (names.length > 2 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(" and "));
