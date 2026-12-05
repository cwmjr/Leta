// What the dashboards' database functions return (migration 20261210000100_dashboards.sql).

import type { TaskType } from "@/lib/scenarios/content";

/** A share of the points, over so many tests. */
export type Figure<Id = string> = { id: Id; percent: number; tests: number };
export type MonthFigure = { month: string; percent: number; tests: number };

export type MissedKind = "offense" | "case" | "step" | "form" | "extra" | "question";
export type Missed = {
  kind: MissedKind;
  label: string;
  /** Something they did that wasn't right, rather than something they left out or got wrong. */
  extra: boolean;
  wrong: number;
  outOf: number;
  /** Null when it came up in several scenarios. */
  scenarioId: string | null;
};

export type PersonResults = { userId: string; percent: number; tests: number; skills: Partial<Record<TaskType, number>>; objectives: Record<string, number> };

/** How people do on finished tests. The last time someone did a scenario counts. */
export type TrainingReport = {
  people: number;
  tested: number;
  tests: number;
  /** Null: nobody has finished a test. */
  average: number | null;
  formsNeeded: number;
  formsDone: number;
  months: MonthFigure[];
  skills: Figure<TaskType>[];
  categories: Figure<string | null>[];
  objectives: Figure[];
  criteria: Figure[];
  missed: Missed[];
  each: PersonResults[];
};

export type PersonStatus = {
  userId: string;
  percent: number | null;
  tests: number;
  lessonsDone: number;
  /** Assignments with something left to do, and how many of those are past their date. */
  open: number;
  overdue: number;
  nextDue: string | null;
  /** Handed in and waiting for a reviewer. */
  waiting: number;
  returned: number;
  lastActive: string | null;
};
export type TrainingStatus = { lessons: number; each: PersonStatus[] };

export type Spending<Id = string> = { id: Id; cost: number; calls: number };
export type AiUsageReport = {
  months: { month: string; cost: number; calls: number }[];
  /** This month, dearest first. */
  features: Spending[];
  /** Null for whoever may not see who. A null id is the server's own work. */
  people: Spending<string | null>[] | null;
};

export type Objective = { id: string; code: string; title: string; category_id: string | null };
