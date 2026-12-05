// What the AI returns when it plans scenarios, writes one, or fills in a form's answers, and how that
// becomes a draft. Pure, so it can be unit-tested and its estimates used in the browser. Nothing the AI says
// is taken on trust: statutes, cases, steps, cells and quotes are all checked against what it was given.

import { z } from "zod";
import { MODELS, estimateCostUsd } from "@/lib/ai/models";
import { isBlank } from "@/lib/forms/grade-field";
import { newBlockId, type FormFieldKey } from "@/lib/learn/blocks";
import { byRef, cellValue, locateQuote, newFieldKey, type PackForm, type SourcePack } from "@/lib/learn/generate";
import { keepCitations, parseRef } from "@/lib/tutor/refs";
import { DEFAULT_WEIGHTS, PLAIN_REPORT, TASK_TYPES, emptyKey, factTexts, keyOf, tidyScenario, type FormAnswers, type Question, type ReportCriterion, type ReportSection, type Scenario, type Task, type TaskKey, type TaskType } from "./content";
import type { ScenarioDifficulty } from "./types";

export const MAX_PLANNED_SCENARIOS = 10;

/** Rough costs, shown before a run. The real cost is recorded against the agency's budget. */
export const PLAN_SCENARIOS_COST = estimateCostUsd(MODELS.lessonWriter, { inputTokens: 12_000, outputTokens: 3_000 });
export const FORM_ANSWERS_COST = estimateCostUsd(MODELS.lessonWriter, { inputTokens: 7_000, outputTokens: 3_000 });
export const SCENARIO_COST = estimateCostUsd(MODELS.lessonWriter, { inputTokens: 25_000, outputTokens: 8_000 }) + FORM_ANSWERS_COST;
export const REPORT_TYPE_COST = estimateCostUsd(MODELS.lessonWriter, { inputTokens: 10_000, outputTokens: 2_000 });

const clip = (s: string, n: number) => s.trim().slice(0, n);
const oneLine = (s: string, n: number) => clip(s.replace(/\s+/g, " "), n);
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------------------------
const DIFFICULTIES = ["basic", "intermediate", "advanced"] as const satisfies readonly ScenarioDifficulty[];

export const scenarioPlanSchema = z.object({
  scenarios: z.array(
    z.object({
      title: z.string().describe("Neutral, like a dispatch call: 'Disturbance on Alder Street'. Trainees see it first, so it can't name the offense, the form or the answer."),
      brief: z.string().describe("Instructions for whoever writes it: the situation and the facts that matter, what makes it hard, which statutes, cases, policy, forms and procedures it turns on (by name, only from the lists), and what a good and a poor answer look like. 80 to 180 words."),
      difficulty: z.enum(DIFFICULTIES),
      events: z.array(z.string()).describe("Refs of the listed events that happen in it, e.g. E2. These decide which forms policy requires, so list exactly what happens."),
      objectives: z.array(z.string()).describe("Refs of the listed objectives it tests, e.g. O4"),
      tasks: z.array(z.enum(TASK_TYPES)).describe("What the trainee does"),
    }),
  ),
  gaps: z.array(z.string()).describe("Things the request needs that the agency's library doesn't cover, one short sentence each. Empty if nothing is missing."),
});

export type PlannedScenario = { title: string; brief: string; difficulty: ScenarioDifficulty; eventIds: string[]; objectiveIds: string[]; tasks: TaskType[] };

/** `events` and `objectives` are by the refs the AI was given. */
export function toScenarioPlans(output: z.infer<typeof scenarioPlanSchema>, events: ReadonlyMap<string, string>, objectives: ReadonlyMap<string, string>, wanted: { count: number; tasks: TaskType[] }): { scenarios: PlannedScenario[]; gaps: string[] } {
  const ids = (refs: string[], known: ReadonlyMap<string, string>) => [...new Set(refs.flatMap((r) => known.get(r.trim().toUpperCase()) ?? []))];
  return {
    scenarios: output.scenarios
      .map((s) => ({
        title: oneLine(s.title, 160),
        brief: clip(s.brief, 6_000),
        difficulty: s.difficulty,
        eventIds: ids(s.events, events),
        objectiveIds: ids(s.objectives, objectives),
        // Only what was asked for; a scenario the AI gave none of it gets all of it.
        tasks: wanted.tasks.filter((t) => s.tasks.includes(t)).length ? wanted.tasks.filter((t) => s.tasks.includes(t)) : wanted.tasks,
      }))
      .filter((s) => s.title && s.brief)
      .slice(0, Math.min(wanted.count, MAX_PLANNED_SCENARIOS)),
    gaps: output.gaps.map((g) => oneLine(g, 400)).filter(Boolean).slice(0, 20),
  };
}

// ---------------------------------------------------------------------------------------------
// Writing a scenario
// ---------------------------------------------------------------------------------------------
export const scenarioOutputSchema = z.object({
  briefing: z.string().describe("Two to four sentences to the trainee as 'you': who they are, when and where, and what they were sent to"),
  narrative: z.string().describe("The facts in plain paragraphs, as 'you' see and hear them, in order, with times"),
  exhibits: z.array(z.object({ title: z.string(), body: z.string() })).describe("Documents the trainee can open, such as a dispatch log, a statement or a records check. Plain text."),
  report: z.object({
    instructions: z.string(),
    model: z.array(z.object({ section: z.number().int().describe("The section's number"), text: z.string() })).describe("One excellent report, section by section"),
    look_for: z.array(z.object({ criterion: z.number().int().describe("The criterion's number"), text: z.string() })).describe("One entry for each criterion, none left out: the facts of this scenario and the decisions the report has to include for full points. Don't repeat the criterion's own description."),
  }),
  procedure: z.object({
    instructions: z.string(),
    ref: z.string().describe("The procedure it comes from, e.g. P1"),
    ordered: z.boolean().describe("True only when a source, safety or plain logic fixes the order of every step"),
    steps: z.array(z.object({ text: z.string(), belongs: z.boolean(), why: z.string() })).describe("The right steps in the right order, then 2 to 5 plausible ones that don't belong here. They're shuffled for the trainee."),
  }),
  legal: z.object({
    instructions: z.string(),
    offenses: z.array(z.object({ ref: z.string(), degree: z.string().describe("The degree or level exactly as the source names it, or empty if it has none"), required: z.boolean().describe("False when a careful officer could reasonably leave it out"), why: z.string().describe("How the facts meet each element or condition, naming the facts") })).describe("Offenses the facts support, and statutes the officer acts under"),
    mistakes: z.array(z.object({ ref: z.string(), why: z.string() })).describe("Listed statutes a new officer might wrongly choose, and why each doesn't fit"),
    cases: z.array(z.object({ ref: z.string(), required: z.boolean(), why: z.string().describe("The rule and how it applies to these facts") })),
    action: z.string().describe("What the officer should do: arrest, cite, release, seek a warrant, and why"),
  }),
  questions: z.array(
    z.object({
      prompt: z.string(),
      kind: z.enum(["single", "multiple", "order", "short"]).describe("One right answer, several, steps to put in order, or a short written answer"),
      choices: z.array(z.string()).describe("For order, the steps in the right order; they're shuffled. Empty for short."),
      correct: z.array(z.number().int()).describe("Numbers of the right choices, counting from 1. Empty for order and short."),
      explanation: z.string(),
      model: z.string().describe("For short: the answer you expect. Otherwise empty."),
    }),
  ),
  guide: z.string().describe("For the reviewer: what the law and policy call for here and why, in 100 to 250 words of Markdown. The only field that cites sources, as [[ref]]."),
  gaps: z.array(z.string()).describe("Things the plan asks for that the sources don't support, so you left them out, and places where the sources this scenario turns on contradict each other. One short sentence each, naming sources in words. Nothing about sources it doesn't use. Empty if there are none."),
});
export type ScenarioOutput = z.infer<typeof scenarioOutputSchema>;

export type ReportShape = { id: string; name?: string; description?: string; sections: ReportSection[]; criteria: ReportCriterion[] } | null;
export const reportShape = (type: ReportShape) => ({ reportTypeId: type?.id ?? "", sections: type?.sections.length ? type.sections : PLAIN_REPORT.sections, criteria: type?.criteria.length ? type.criteria : PLAIN_REPORT.criteria });

const plain = (s: string, n = 20_000) => keepCitations(clip(s, n), new Set()).text;

/**
 * Turns the AI's scenario into a draft. Keeps what's in `current` that the AI doesn't write: the video and its
 * transcript, and the ids, names, weights and forms of tasks that are already there.
 */
export function buildScenario(output: ScenarioOutput, pack: SourcePack, opts: { current: Scenario; tasks: TaskType[]; reportType: ReportShape }): { scenario: Scenario; notes: string[] } {
  const notes = output.gaps.map((g) => oneLine(g, 500)).filter(Boolean);
  const { current } = opts;
  const filmed = current.content.media !== null;
  const sourceOf = (ref: string, kind: "law" | "case") => {
    const parsed = parseRef(ref);
    return parsed?.kind === kind ? pack.sources.find((s) => s.ref === `${kind}:${parsed.prefix}`) : undefined;
  };
  const tasks: Task[] = [];
  const keys: Record<string, TaskKey> = {};

  // One of each kind is written. If a person added a second one, it stays as it was.
  for (const type of opts.tasks) {
    const before = current.content.tasks.find((t) => t.type === type);
    const base = { id: before?.id ?? newBlockId(), title: before?.title ?? "", weight: before?.weight ?? DEFAULT_WEIGHTS[type] };
    const add = (task: Task, key: TaskKey) => {
      tasks.push(task);
      keys[task.id] = key;
    };
    switch (type) {
      case "report": {
        const shape = before?.type === "report" && before.sections.length ? { reportTypeId: before.reportTypeId, sections: before.sections, criteria: before.criteria } : reportShape(opts.reportType);
        const byNumber = <T extends { id: string }>(items: T[], written: { n: number; text: string }[]) => Object.fromEntries(written.flatMap((w) => (items[w.n - 1] && w.text.trim() ? [[items[w.n - 1].id, w.text]] : [])));
        const model = byNumber(shape.sections, output.report.model.map((m) => ({ n: m.section, text: plain(m.text) })));
        const lookFor = byNumber(shape.criteria, output.report.look_for.map((l) => ({ n: l.criterion, text: plain(l.text, 2_000) })));
        if (!Object.keys(model).length) notes.push("The AI didn't write a model report. Add one, so reviewers have something to compare with.");
        const unsaid = shape.criteria.filter((c) => !lookFor[c.id]);
        if (unsaid.length) notes.push(`The AI didn't say what full points take for ${unsaid.map((c) => `“${c.title}”`).join(", ")}. Add it under the report task: the report is scored by it.`);
        add({ ...base, type, instructions: plain(output.report.instructions), ...shape }, { type, model, lookFor });
        break;
      }
      case "forms":
        // Their answers are written afterwards, from the finished facts.
        add({ ...base, type, instructions: before?.instructions ?? "" }, before ? keyOf(current.keys, before) : emptyKey("forms"));
        break;
      case "procedure": {
        const procedure = byRef(pack.procedures, output.procedure.ref, (p) => p.title);
        const steps = output.procedure.steps.map((s) => ({ ...s, id: newBlockId(), text: oneLine(plain(s.text), 600) })).filter((s) => s.text).slice(0, 40);
        const correct = steps.filter((s) => s.belongs).map((s) => s.id);
        if (steps.length < 2 || !correct.length) {
          notes.push("Left out the procedure task: nothing in your library gives the steps for this.");
          break;
        }
        if (!procedure) notes.push("The procedure's steps aren't tied to one in your library. Check them against your policy.");
        add(
          { ...base, type, instructions: plain(output.procedure.instructions), steps: steps.map(({ id, text }) => ({ id, text })) },
          { type, procedureId: procedure?.id ?? "", correct, ordered: output.procedure.ordered, why: Object.fromEntries(steps.flatMap((s) => (s.why.trim() ? [[s.id, plain(s.why, 2_000)]] : []))) },
        );
        break;
      }
      case "legal": {
        const { legal } = output;
        const seen = new Set<string>();
        const known = <T extends { ref: string }>(items: T[], kind: "law" | "case") =>
          items.flatMap((i) => {
            const source = sourceOf(i.ref, kind);
            if (!source || seen.has(source.id)) return [];
            seen.add(source.id);
            return [{ item: i, source }];
          });
        const offenses = known(legal.offenses, "law");
        const mistakes = known(legal.mistakes, "law");
        const cases = known(legal.cases, "case");
        const dropped = legal.offenses.length + legal.mistakes.length + legal.cases.length - offenses.length - mistakes.length - cases.length;
        if (dropped) notes.push(`Left out ${count(dropped, "statute or case", "statutes and cases")} that ${dropped === 1 ? "isn't" : "aren't"} in your training set, or that came up twice.`);
        if (!offenses.length && !cases.length) {
          notes.push("Left out the legal analysis: no statute or case in your training set fits this.");
          break;
        }
        add(
          { ...base, type, instructions: plain(legal.instructions), askCases: cases.some((c) => c.item.required), askAction: legal.action.trim() !== "" },
          {
            type,
            offenses: offenses.map(({ item, source }) => ({ id: newBlockId(), sectionId: source.id, degree: oneLine(item.degree, 200), required: item.required, reasoning: plain(item.why, 2_000) })),
            wrong: mistakes.map(({ item, source }) => ({ id: newBlockId(), sectionId: source.id, why: plain(item.why, 2_000) })),
            cases: cases.map(({ item, source }) => ({ id: newBlockId(), caseId: source.id, required: item.required, application: plain(item.why, 2_000) })),
            action: plain(legal.action, 2_000),
          },
        );
        for (const { source } of [...offenses, ...cases]) for (const w of source.warnings) notes.push(`${source.label}: ${w}`);
        break;
      }
      case "questions": {
        const answers: Extract<TaskKey, { type: "questions" }>["answers"] = {};
        const questions = output.questions.slice(0, 30).flatMap((q): Question[] => {
          const id = newBlockId();
          const prompt = plain(q.prompt, 2_000);
          const choices = q.kind === "short" ? [] : q.choices.slice(0, 10).map((c) => ({ id: newBlockId(), text: oneLine(plain(c), 600) }));
          const correct = q.kind === "order" ? choices.map((c) => c.id) : [...new Set(q.correct)].flatMap((n) => choices[n - 1]?.id ?? []);
          const usable = q.kind === "short" ? q.model.trim() !== "" : choices.length >= 2 && choices.every((c) => c.text) && (q.kind === "single" ? correct.length === 1 : correct.length > 0);
          if (!prompt || !usable) return [];
          answers[id] = { correct, explanation: plain(q.explanation, 2_000), model: q.kind === "short" ? plain(q.model, 2_000) : "" };
          return [{ id, prompt, kind: q.kind, choices }];
        });
        if (questions.length < output.questions.length) notes.push(`Left out ${count(output.questions.length - questions.length, "question")} without a clear right answer.`);
        if (questions.length) add({ ...base, type, instructions: before?.instructions ?? "", questions }, { type, answers });
        break;
      }
    }
  }
  for (const t of current.content.tasks) {
    if (tasks.some((x) => x.id === t.id) || (opts.tasks.includes(t.type) && current.content.tasks.find((x) => x.type === t.type) === t)) continue;
    tasks.push(t);
    keys[t.id] = keyOf(current.keys, t);
  }

  const { text: guide, dropped } = keepCitations(clip(output.guide, 20_000), new Set(pack.sources.map((s) => s.ref)));
  if (dropped.length) notes.push(`Removed ${count(dropped.length, "citation")} of something that isn't in your library from the reviewer's guide. Check that it's still supported.`);
  const scenario = tidyScenario({
    content: {
      briefing: plain(output.briefing) || current.content.briefing,
      media: current.content.media,
      narrative: filmed ? current.content.narrative : plain(output.narrative),
      exhibits: filmed ? current.content.exhibits : output.exhibits.map((e) => ({ id: newBlockId(), title: oneLine(e.title, 160), body: plain(e.body) })).filter((e) => e.title && e.body).slice(0, 20),
      tasks,
    },
    keys: { ...current.keys, guide, tasks: keys },
  });
  return { scenario, notes: [...new Set(notes)].slice(0, 60) };
}

// ---------------------------------------------------------------------------------------------
// Answers for a form
// ---------------------------------------------------------------------------------------------
export const formOutputSchema = z.object({
  why: z.string().describe("Why this situation needs the form, in one sentence"),
  cells: z.array(
    z.object({
      field: z.string().describe("The cell's key"),
      answers: z.array(z.string()).describe("Every answer that should count as right. Empty when the cell stays blank."),
      blank: z.boolean().describe("True when a careful officer would leave it empty"),
      quote: z.string().describe("The words of the facts the answer comes from, copied exactly. Empty for a blank cell."),
      explanation: z.string().describe("One sentence for the trainee: the fact or rule that decides it"),
    }),
  ),
  missing: z.array(z.string()).describe("Keys of cells an officer would have to fill in but that the facts don't settle"),
});

/** A form's answers from the AI. An answer whose quote isn't in the facts is kept, and listed for a person to check. */
export function buildFormAnswers(output: z.infer<typeof formOutputSchema>, form: PackForm, facts: string[], before?: FormAnswers): { answers: FormAnswers; notes: string[] } {
  const notes: string[] = [];
  const fields = new Map(form.fields.map((f) => [f.key, f]));
  const used = new Set<string>();
  let unfit = 0;
  const unsupported: string[] = [];
  const keys = output.cells.flatMap((c): FormFieldKey[] => {
    const field = fields.get(c.field.trim());
    if (!field || used.has(field.key) || field.grading_method === "not_graded") {
      if (!field) unfit++;
      return [];
    }
    const expected = c.blank ? [] : [...new Set(c.answers.flatMap((a) => (field.grading_method === "keywords" ? clip(a, 2_000) : cellValue(field, a)) ?? []))].filter(Boolean).slice(0, 20);
    const saysBlank = c.blank || c.answers.every((a) => isBlank(a));
    if (!expected.length && !saysBlank && field.field_type !== "checkbox") {
      unfit++;
      return [];
    }
    used.add(field.key);
    const quote = facts.map((t) => locateQuote(t, c.quote)).find(Boolean) ?? "";
    if (!quote && expected.length) unsupported.push(field.label);
    return [{ ...newFieldKey(field, expected, plain(c.explanation, 2_000)), quote: clip(quote, 2_000) }];
  });
  const order = new Map(form.fields.map((f, i) => [f.key, i]));
  keys.sort((a, b) => order.get(a.fieldKey)! - order.get(b.fieldKey)!);
  const list = (labels: string[]) => labels.slice(0, 6).join(", ") + (labels.length > 6 ? ` and ${labels.length - 6} more` : "");
  if (unfit) notes.push(`${form.name}: left out ${count(unfit, "answer")} that didn't fit the form's cells.`);
  if (unsupported.length) notes.push(`${form.name}: the facts don't say this word for word, so check ${list(unsupported)}.`);
  const unsettled = [...new Set(output.missing.flatMap((m) => (used.has(m.trim()) ? [] : (fields.get(m.trim())?.label ?? []))))];
  if (unsettled.length) notes.push(`${form.name}: the facts don't settle ${list(unsettled)}. Add them to the facts, or leave those cells ungraded.`);
  if (!keys.length) notes.push(`${form.name}: the AI gave no answers that fit. Fill them in by hand.`);
  return { answers: { id: before?.id ?? newBlockId(), formId: form.formId, formVersionId: form.versionId, why: plain(output.why, 2_000) || before?.why || "", fields: keys }, notes };
}

/** Puts a form's answers into the scenario's forms task, in place of the ones it had. */
export function withFormAnswers(scenario: Scenario, answers: FormAnswers[]): Scenario {
  const task = scenario.content.tasks.find((t) => t.type === "forms");
  if (!task || !answers.length) return scenario;
  const key = keyOf(scenario.keys, task as { id: string; type: "forms" });
  const forms = [...key.forms.map((f) => answers.find((a) => a.formId === f.formId) ?? f), ...answers.filter((a) => !key.forms.some((f) => f.formId === a.formId))];
  return { ...scenario, keys: { ...scenario.keys, tasks: { ...scenario.keys.tasks, [task.id]: { ...key, none: false, forms } } } };
}

export const factStrings = (scenario: Scenario) => factTexts(scenario).map((t) => t.text);

/** A scenario as the AI would have written it, to show it what to rewrite. */
export function describeScenario({ content, keys }: Scenario, pack: SourcePack): object {
  const law = (id: string) => pack.sources.find((s) => s.id === id)?.ref ?? "";
  return {
    briefing: content.briefing,
    narrative: content.narrative,
    exhibits: content.exhibits.map(({ title, body }) => ({ title, body })),
    tasks: content.tasks.flatMap((t): object[] => {
      const key = keys.tasks[t.id];
      if (t.type === "report" && key?.type === "report") return [{ type: t.type, instructions: t.instructions, model: t.sections.map((s, i) => ({ section: i + 1, text: key.model[s.id] ?? "" })), look_for: t.criteria.map((c, i) => ({ criterion: i + 1, text: key.lookFor[c.id] ?? "" })) }];
      if (t.type === "procedure" && key?.type === "procedure") {
        const steps = [...key.correct, ...t.steps.map((s) => s.id).filter((id) => !key.correct.includes(id))];
        return [{ type: t.type, instructions: t.instructions, ordered: key.ordered, steps: steps.map((id) => ({ text: t.steps.find((s) => s.id === id)?.text ?? "", belongs: key.correct.includes(id), why: key.why[id] ?? "" })) }];
      }
      if (t.type === "legal" && key?.type === "legal") return [{ type: t.type, instructions: t.instructions, offenses: key.offenses.map((o) => ({ ref: law(o.sectionId), degree: o.degree, required: o.required, why: o.reasoning })), mistakes: key.wrong.map((w) => ({ ref: law(w.sectionId), why: w.why })), cases: key.cases.map((c) => ({ ref: law(c.caseId), required: c.required, why: c.application })), action: key.action }];
      if (t.type === "questions" && key?.type === "questions") return [{ type: t.type, questions: t.questions.map((q) => ({ prompt: q.prompt, kind: q.kind, choices: q.choices.map((c) => c.text), right: (key.answers[q.id]?.correct ?? []).map((id) => q.choices.find((c) => c.id === id)?.text ?? ""), model: key.answers[q.id]?.model ?? "" })) }];
      return [];
    }),
    guide: keys.guide,
  };
}

// ---------------------------------------------------------------------------------------------
// Report types
// ---------------------------------------------------------------------------------------------
export const reportTypeSchema = z.object({
  description: z.string().describe("When officers write this report, in one sentence"),
  sections: z.array(z.object({ title: z.string(), guidance: z.string().describe("What goes in it and how, from the agency's standards, in one to three sentences"), required: z.boolean() })).describe("The report's sections, in order"),
  criteria: z.array(z.object({ title: z.string().describe("Two to five words"), description: z.string().describe("What full points look like, in one or two sentences that a reviewer can check"), points: z.number().int() })).describe("4 to 8 things it's graded on, worth 5 to 20 points each. Always include one on following agency policy."),
  gaps: z.array(z.string()).describe("What the agency's documents don't say about this report. Empty if nothing is missing."),
});

export function toReportType(output: z.infer<typeof reportTypeSchema>): { description: string; sections: ReportSection[]; criteria: ReportCriterion[]; gaps: string[] } {
  return {
    description: clip(output.description, 2_000),
    sections: output.sections.map((s) => ({ id: newBlockId(), title: oneLine(s.title, 120), guidance: plain(s.guidance, 2_000), required: s.required })).filter((s) => s.title).slice(0, 20),
    criteria: output.criteria.map((c) => ({ id: newBlockId(), title: oneLine(c.title, 160), description: plain(c.description, 2_000), points: Math.min(100, Math.max(1, Math.round(c.points) || 5)) })).filter((c) => c.title).slice(0, 20),
    gaps: output.gaps.map((g) => oneLine(g, 400)).filter(Boolean).slice(0, 10),
  };
}
