// What the figures say: what's strong, what needs work, who needs help. Pure, so it can be unit-tested.

import type { TaskType } from "@/lib/scenarios/content";
import type { AiUsageReport, Figure, Missed, MissedKind, MonthFigure, PersonResults, PersonStatus } from "./types";

/** The same line as for suggesting lessons (src/lib/scenarios/remedy.ts). */
export const GOOD = 80;
/** Below this, someone needs help with it. */
export const WEAK = 60;

export type Level = "good" | "fair" | "weak";
export const levelOf = (percent: number): Level => (percent >= GOOD ? "good" : percent >= WEAK ? "fair" : "weak");
export const LEVEL_LABELS: Record<Level, string> = { good: "Good", fair: "Getting there", weak: "Needs work" };

export const SKILL_LABELS: Record<TaskType, string> = { report: "Report writing", forms: "Forms", procedure: "Procedure", legal: "Law", questions: "Questions" };
export const SKILLS = Object.keys(SKILL_LABELS) as TaskType[];

export const MISSED_LABELS: Record<MissedKind, string> = { offense: "Statutes", case: "Cases", step: "Procedure steps", form: "Forms", extra: "Forms that weren't needed", question: "Questions" };
export const MISSED_KINDS = Object.keys(MISSED_LABELS) as MissedKind[];

/** "78%", without pretending to more than there is. */
export const percentText = (n: number) => `${Math.round(n)}%`;
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export const weakestFirst = <T extends Figure<unknown>>(figures: T[]): T[] => [...figures].sort((a, b) => a.percent - b.percent || b.tests - a.tests);

/** How many people are below the line on each objective. */
export function strugglingWith(each: PersonResults[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const person of each) for (const [id, percent] of Object.entries(person.objectives)) if (percent < WEAK) out.set(id, (out.get(id) ?? 0) + 1);
  return out;
}

/** "2026-12" for a moment, in the time zone the database counts in. */
export const monthOf = (iso: string) => iso.slice(0, 7);
export const monthLabel = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
/** The past `n` months, this one last. */
export function lastMonths(now: string, n: number): string[] {
  const [year, month] = monthOf(now).split("-").map(Number);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(year, month - n + i, 1)).toISOString().slice(0, 7));
}
/** One entry for each of the past months; null where there's nothing. */
export const byMonth = <T extends MonthFigure | AiUsageReport["months"][number]>(months: T[], now: string, n = 6): { month: string; entry: T | null }[] =>
  lastMonths(now, n).map((month) => ({ month, entry: months.find((m) => m.month === month) ?? null }));

export const missedByKind = (missed: Missed[]): { kind: MissedKind; items: Missed[] }[] => MISSED_KINDS.map((kind) => ({ kind, items: missed.filter((m) => m.kind === kind) })).filter((g) => g.items.length > 0);

// ---------------------------------------------------------------------------------------------
// Who needs a look
// ---------------------------------------------------------------------------------------------
const DAY = 86_400_000;
/** Someone with open work who hasn't done anything for this long. */
export const QUIET_DAYS = 14;

/** Why a trainee needs a look, the most pressing first. Empty: nothing does. */
export function concerns(p: PersonStatus, now: number): string[] {
  const out: string[] = [];
  if (p.overdue) out.push(`${p.overdue} overdue`);
  if (p.percent !== null && p.percent < WEAK) out.push(`averages ${percentText(p.percent)}`);
  if (p.open && (p.lastActive === null || now - Date.parse(p.lastActive) > QUIET_DAYS * DAY)) out.push(p.lastActive ? "quiet for two weeks" : "hasn't started");
  return out;
}

// ---------------------------------------------------------------------------------------------
// What to go back to
// ---------------------------------------------------------------------------------------------
export type LessonToReview = { id: string; title: string; module: string; reason: string };
type Teaches = { id: string; title: string; module: string; objectiveIds: string[] };

/**
 * Lessons for someone's weak spots: what a reviewer asked them to go back to comes first, then published lessons
 * that teach an objective they're below the line on, the weakest objective first.
 */
export function lessonsToReview(asked: LessonToReview[], results: PersonResults | undefined, lessons: Teaches[], objectives: { id: string; code: string; title: string }[], max = 5): LessonToReview[] {
  const out = new Map(asked.map((l) => [l.id, l]));
  const weak = Object.entries(results?.objectives ?? {})
    .filter(([, percent]) => percent < GOOD)
    .sort((a, b) => a[1] - b[1]);
  for (const [id] of weak) {
    const objective = objectives.find((o) => o.id === id);
    if (!objective) continue;
    for (const l of lessons) if (l.objectiveIds.includes(id) && !out.has(l.id)) out.set(l.id, { id: l.id, title: l.title, module: l.module, reason: `Teaches ${[objective.code, objective.title].filter(Boolean).join(" ")}` });
  }
  return [...out.values()].slice(0, max);
}

// ---------------------------------------------------------------------------------------------
// AI budget
// ---------------------------------------------------------------------------------------------
export type BudgetState = "ok" | "near" | "out";
/** Runs are refused once they'd go over, so "out" means there's no room for even a small one. */
export function budgetState(spent: number, budget: number): BudgetState {
  if (budget - spent < 0.01) return "out";
  return spent >= budget * 0.8 ? "near" : "ok";
}

const FEATURES: Record<string, string> = {
  tutor: "Tutor",
  tutor_search: "Tutor",
  lesson_write: "Writing lessons",
  module_plan: "Planning modules",
  lesson_sources: "Finding sources for lessons and scenarios",
  scenario_plan: "Planning scenarios",
  scenario_write: "Writing scenarios",
  report_type: "Setting up report types",
  compliance_check: "Compliance checks",
  lesson_feedback: "Feedback on practice",
  share_feedback: "Feedback for visitors on public links",
  practice_scoring: "Scoring practice",
  test_scoring: "Scoring and reading tests",
  law_details: "Reading what a law book is",
  document_details: "Reading documents' titles and dates",
  document_indexing: "Indexing and searching the library",
  document_search: "Indexing and searching the library",
  law_indexing: "Indexing and searching the library",
  case_indexing: "Indexing and searching the library",
  form_field_detection: "Finding cells on forms",
  library_proposals: "Setting up the library",
  law_elements: "Elements of statutes",
  case_brief: "Briefing cases",
  training_suggestions: "Suggesting statutes and cases",
};
/** What an AI feature is called, for people. */
export const featureLabel = (id: string) => FEATURES[id] ?? (id.charAt(0).toUpperCase() + id.slice(1)).replaceAll("_", " ");

/** Features that go by the same name, added up, dearest first. */
export function spendingByFeature(features: AiUsageReport["features"]): { label: string; cost: number; calls: number }[] {
  const out = new Map<string, { label: string; cost: number; calls: number }>();
  for (const f of features) {
    const label = featureLabel(f.id);
    const sum = out.get(label) ?? { label, cost: 0, calls: 0 };
    out.set(label, { label, cost: sum.cost + Number(f.cost), calls: sum.calls + f.calls });
  }
  return [...out.values()].sort((a, b) => b.cost - a.cost || a.label.localeCompare(b.label));
}
