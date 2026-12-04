// Checks handed-in work against a scenario's answers, as far as that can be done without judgment. What
// needs judgment (writing, explanations, free text on forms) comes back as "review", for AI or a person.
// Pure, so it can be unit-tested.

import { gradeField } from "@/lib/forms/grade-field";
import type { FormField } from "@/lib/library/types";
import { keyOf, type Scenario, type Task } from "./content";
import { responseOf, type ResponseOf, type Work } from "./work";
import { UNREVIEWED, type FormsMode, type ScoreRow } from "./types";

export type GradeForm = { formId: string; name: string; fields: Pick<FormField, "key" | "label" | "field_type" | "options" | "grading_method" | "points">[] };
export type GradeContext = {
  /** Forms by version id: the ones in the answers and the ones the trainee filled in. */
  forms: Record<string, GradeForm>;
  formsMode: FormsMode;
  /** How statutes and cases are called, by id. */
  laws: Record<string, string>;
  cases: Record<string, { name: string; overruled: boolean }>;
};

/** What each thing is worth. Tasks are weighed against each other afterwards, so only proportions matter. */
export const POINTS = { rightForm: 2, extra: 1, step: 1, offense: 3, reasoning: 2, controllingCase: 2, application: 2, action: 2, choice: 1, short: 2, emptySection: 2 } as const;

type Row = Omit<ScoreRow, "task_id" | "sort_order">;
const round = (n: number) => Math.round(n * 100) / 100;
const row = (item: string, label: string, status: Row["status"], score: number, max: number, note = ""): Row => ({
  ...UNREVIEWED,
  item,
  label: label.slice(0, 600),
  status,
  score: round(score),
  max_score: round(max),
  scored_by: status === "review" ? null : "auto",
  note: note.slice(0, 4_000),
});
const right = (item: string, label: string, max: number, note = "") => row(item, label, "correct", max, max, note);
const wrong = (item: string, label: string, max: number, note = "") => row(item, label, "incorrect", 0, max, note);
/** Something written that's worth reading, or nothing at all. */
const written = (item: string, label: string, text: string | undefined, max: number, expected = "") => (text?.trim() ? row(item, label, "review", 0, max, expected) : wrong(item, label, max, expected || "Left empty."));

const ORDINALS: Record<string, string> = { "1st": "first", "2nd": "second", "3rd": "third", "4th": "fourth", "5th": "fifth" };

/** "3rd-degree felony" and "Felony, third degree" are the same degree. */
export function isSameDegree(a: string, b: string): boolean {
  const words = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => ORDINALS[w] ?? w).filter((w) => !["degree", "of", "the"].includes(w)).sort().join(" ");
  return words(a) === words(b);
}

/** The most of `given` that's already in the right order: those keep their full point. */
export function inOrder(given: string[], correct: string[]): Set<string> {
  const places = given.map((g) => correct.indexOf(g));
  // The longest run of rising places that ends at each step.
  const best: number[][] = [];
  for (const [i, place] of places.entries()) {
    let chain: number[] = [];
    for (let j = 0; j < i; j++) if (places[j] < place && best[j].length > chain.length) chain = best[j];
    best.push([...chain, i]);
  }
  const longest = best.reduce((a, b) => (b.length > a.length ? b : a), [] as number[]);
  return new Set(longest.map((i) => given[i]));
}

function gradeForms(scenario: Scenario, task: Extract<Task, { type: "forms" }>, response: ResponseOf<"forms">, ctx: GradeContext): Row[] {
  const rows: Row[] = [];
  const key = keyOf(scenario.keys, task);
  // Leaving forms alone is only an answer when the trainee had to work it out.
  if (key.none && ctx.formsMode === "identify" && !response.forms.length) return [right("none", "No form is needed here", POINTS.rightForm)];
  for (const wanted of key.forms) {
    const form = ctx.forms[wanted.formVersionId];
    if (!form) continue;
    const fields = new Map(form.fields.map((f) => [f.key, f]));
    const graded = wanted.fields.flatMap((k) => {
      const field = fields.get(k.fieldKey);
      return field && field.grading_method !== "not_graded" && field.points > 0 ? [{ field, key: k }] : [];
    });
    const done = response.forms.find((f) => f.formId === wanted.formId);
    const item = `form:${wanted.formId}`;
    if (!done) {
      const total = graded.reduce((n, g) => n + g.field.points, 0) + (ctx.formsMode === "identify" ? POINTS.rightForm : 0);
      rows.push(wrong(item, `${form.name} wasn't completed`, total || POINTS.rightForm, wanted.why));
      continue;
    }
    if (ctx.formsMode === "identify") rows.push(right(item, `${form.name} is needed here`, POINTS.rightForm, wanted.why));
    for (const g of graded) {
      const result = gradeField(g.field, g.key, done.values[g.field.key]);
      if (result.status === "skipped") continue;
      rows.push(row(`${item}:${g.field.key}`, `${form.name}: ${g.field.label}`, result.status, result.score, result.max, g.key.explanation));
    }
  }
  for (const f of response.forms) {
    if (key.forms.some((k) => k.formId === f.formId)) continue;
    rows.push(wrong(`extra:${f.formId}`, `${ctx.forms[f.versionId]?.name ?? "A form"} isn't needed here`, key.none ? POINTS.rightForm : POINTS.extra));
  }
  return rows;
}

function gradeProcedure(scenario: Scenario, task: Extract<Task, { type: "procedure" }>, response: ResponseOf<"procedure">): Row[] {
  const key = keyOf(scenario.keys, task);
  const text = new Map(task.steps.map((s) => [s.id, s.text]));
  const given = [...new Set(response.steps.filter((s) => text.has(s)))];
  const correct = key.correct.filter((s) => text.has(s));
  const placed = key.ordered ? inOrder(given.filter((g) => correct.includes(g)), correct) : new Set(given);
  return [
    ...correct.map((s) => {
      const label = text.get(s)!;
      if (!given.includes(s)) return wrong(`step:${s}`, label, POINTS.step, key.why[s] || "This step was left out.");
      if (placed.has(s)) return right(`step:${s}`, label, POINTS.step, key.why[s]);
      return row(`step:${s}`, label, "partial", POINTS.step / 2, POINTS.step, key.why[s] || `It belongs at step ${correct.indexOf(s) + 1}.`);
    }),
    ...given.filter((g) => !correct.includes(g)).map((g) => wrong(`step:${g}`, text.get(g)!, POINTS.extra, key.why[g] || "This doesn't belong here.")),
  ];
}

function gradeLegal(scenario: Scenario, task: Extract<Task, { type: "legal" }>, response: ResponseOf<"legal">, ctx: GradeContext): Row[] {
  const key = keyOf(scenario.keys, task);
  const rows: Row[] = [];
  const lawName = (id: string) => ctx.laws[id] ?? "A statute";
  const caseName = (id: string) => ctx.cases[id]?.name ?? "A case";

  for (const o of key.offenses) {
    const given = response.offenses.find((g) => g.sectionId === o.sectionId);
    const label = [lawName(o.sectionId), o.degree].filter(Boolean).join(", ");
    if (!given) {
      if (o.required) rows.push(wrong(`offense:${o.sectionId}`, label, POINTS.offense + POINTS.reasoning, o.reasoning || "This was missed."));
      continue;
    }
    // It fits, but they'd have been right to leave it out too.
    if (!o.required) continue;
    const sameDegree = !o.degree || isSameDegree(o.degree, given.degree);
    rows.push(sameDegree ? right(`offense:${o.sectionId}`, label, POINTS.offense) : row(`offense:${o.sectionId}`, label, "partial", POINTS.offense / 2, POINTS.offense, `Right statute, wrong degree: ${given.degree || "none given"}.`));
    rows.push(written(`reasoning:${o.sectionId}`, `How the facts meet ${lawName(o.sectionId)}`, given.reasoning, POINTS.reasoning, o.reasoning));
  }
  for (const g of response.offenses) {
    if (key.offenses.some((o) => o.sectionId === g.sectionId)) continue;
    const known = key.wrong.find((w) => w.sectionId === g.sectionId);
    rows.push(wrong(`offense:${g.sectionId}`, `${lawName(g.sectionId)} doesn't fit`, POINTS.extra, known?.why || "It isn't in the answers. A reviewer can count it if the facts support it."));
  }

  if (task.askCases) {
    for (const c of key.cases) {
      const given = response.cases.find((g) => g.caseId === c.caseId);
      if (!given) {
        if (c.required) rows.push(wrong(`case:${c.caseId}`, caseName(c.caseId), POINTS.controllingCase + POINTS.application, c.application || "This case controls here."));
        continue;
      }
      if (!c.required) continue;
      rows.push(right(`case:${c.caseId}`, caseName(c.caseId), POINTS.controllingCase));
      rows.push(written(`application:${c.caseId}`, `How ${caseName(c.caseId)} applies`, given.application, POINTS.application, c.application));
    }
    for (const g of response.cases) {
      if (key.cases.some((c) => c.caseId === g.caseId)) continue;
      rows.push(wrong(`case:${g.caseId}`, `${caseName(g.caseId)} doesn't control here`, POINTS.extra, ctx.cases[g.caseId]?.overruled ? "It has been overruled, so it isn't good law." : "It isn't in the answers. A reviewer can count it if it applies."));
    }
  }
  if (task.askAction) rows.push(written("action", "What the officer should do", response.action, POINTS.action, key.action));
  return rows;
}

function gradeQuestions(scenario: Scenario, task: Extract<Task, { type: "questions" }>, response: ResponseOf<"questions">): Row[] {
  const key = keyOf(scenario.keys, task);
  return task.questions.map((q) => {
    const answer = key.answers[q.id];
    const item = `question:${q.id}`;
    if (q.kind === "short") return written(item, q.prompt, response.text[q.id], POINTS.short, answer?.model);
    const valid = new Set(q.choices.map((c) => c.id));
    const given = [...new Set((response.choices[q.id] ?? []).filter((c) => valid.has(c)))];
    const correct = (answer?.correct ?? []).filter((c) => valid.has(c));
    const same = given.length === correct.length && correct.length > 0 && (q.kind === "order" ? given.every((g, i) => g === correct[i]) : given.every((g) => correct.includes(g)));
    return same ? right(item, q.prompt, POINTS.choice, answer?.explanation) : wrong(item, q.prompt, POINTS.choice, answer?.explanation);
  });
}

function gradeReport(scenario: Scenario, task: Extract<Task, { type: "report" }>, response: ResponseOf<"report">): Row[] {
  const key = keyOf(scenario.keys, task);
  const blank = task.sections.every((s) => !response.sections[s.id]?.trim());
  return [
    ...(blank ? [] : task.sections.filter((s) => s.required && !response.sections[s.id]?.trim()).map((s) => wrong(`section:${s.id}`, `${s.title} was left empty`, POINTS.emptySection))),
    ...task.criteria
      .filter((c) => c.points > 0)
      .map((c) => (blank ? wrong(`criterion:${c.id}`, c.title, c.points, "No report was written.") : row(`criterion:${c.id}`, c.title, "review", 0, c.points, key.lookFor[c.id] || c.description))),
  ];
}

/** Every score that can be given right away, and a row for each thing that still needs judgment. */
export function gradeWork(scenario: Scenario, work: Work, ctx: GradeContext): ScoreRow[] {
  return scenario.content.tasks
    .flatMap((task) => {
      const rows = (() => {
        switch (task.type) {
          case "report":
            return gradeReport(scenario, task, responseOf(work, task));
          case "forms":
            return gradeForms(scenario, task, responseOf(work, task), ctx);
          case "procedure":
            return gradeProcedure(scenario, task, responseOf(work, task));
          case "legal":
            return gradeLegal(scenario, task, responseOf(work, task), ctx);
          case "questions":
            return gradeQuestions(scenario, task, responseOf(work, task));
        }
      })();
      return rows.map((r) => ({ ...r, task_id: task.id }));
    })
    .map((r, i) => ({ ...r, sort_order: i }));
}

export type TaskSummary = {
  taskId: string;
  earned: number;
  max: number;
  /** Things a person still has to score. */
  waiting: number;
  /** Null: nothing in it has been scored yet. */
  percent: number | null;
};

/**
 * Adds scores up by task, and weighs the tasks into one percentage. Only what's been scored counts. The total
 * that's stored comes from the same sum in the database (private.refresh_grade).
 */
export function summarize(tasks: Pick<Task, "id" | "weight">[], scores: Pick<ScoreRow, "task_id" | "status" | "score" | "max_score">[]): { tasks: TaskSummary[]; percent: number | null; waiting: number } {
  const summaries = tasks.map((task): TaskSummary => {
    const own = scores.filter((s) => s.task_id === task.id);
    const counted = own.filter((s) => s.status !== "review");
    const earned = round(counted.reduce((n, s) => n + Number(s.score), 0));
    const max = round(counted.reduce((n, s) => n + Number(s.max_score), 0));
    return { taskId: task.id, earned, max, waiting: own.length - counted.length, percent: max > 0 ? round((earned / max) * 100) : null };
  });
  let sum = 0;
  let weights = 0;
  for (const [i, s] of summaries.entries()) {
    if (s.percent === null) continue;
    sum += s.percent * tasks[i].weight;
    weights += tasks[i].weight;
  }
  return { tasks: summaries, percent: weights > 0 ? round(sum / weights) : null, waiting: summaries.reduce((n, s) => n + s.waiting, 0) };
}
