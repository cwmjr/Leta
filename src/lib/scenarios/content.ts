// What a scenario is made of. The facts and tasks are what a trainee gets once they start; anything that
// would give an answer away (required forms, right steps, offenses, model report, the video's transcript)
// is kept apart in `keys`, which trainees can't read. Pure, so it can be unit-tested and used in the browser.

import { z } from "zod";
import { keySchemas, newBlockId, type Block, type LessonContent } from "@/lib/learn/blocks";

const id = z.string().regex(/^[a-z0-9-]{4,40}$/);
const uuidOrEmpty = z.string().max(40);
const title = z.string().trim().max(160);
const long = z.string().max(20_000);
const short = z.string().max(2_000);

export const TASK_TYPES = ["report", "forms", "procedure", "legal", "questions"] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const TASK_LABELS: Record<TaskType, string> = {
  report: "Report",
  forms: "Forms",
  procedure: "Procedure",
  legal: "Legal analysis",
  questions: "Questions",
};
export const TASK_HINTS: Record<TaskType, string> = {
  report: "Write it up in your report's sections",
  forms: "Fill in the forms your policy requires",
  procedure: "Choose the steps and put them in order",
  legal: "Statutes, degrees, controlling cases and what to do",
  questions: "Choices scored right away, or short answers",
};

// ---------------------------------------------------------------------------------------------
// Facts and tasks
// ---------------------------------------------------------------------------------------------
export const reportSection = z.object({ id, title: z.string().trim().max(120), guidance: short, required: z.boolean() });
export const reportCriterion = z.object({ id, title: z.string().trim().max(160), description: short, points: z.number().min(0).max(100) });
export type ReportSection = z.infer<typeof reportSection>;
export type ReportCriterion = z.infer<typeof reportCriterion>;

const seconds = z.number().int().min(0).max(86_400).nullable();
export const mediaSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("youtube"), youtubeId: z.string().regex(/^[A-Za-z0-9_-]{11}$/).or(z.literal("")), start: seconds, end: seconds }),
  z.object({ type: z.literal("footage"), videoId: uuidOrEmpty, start: seconds, end: seconds }),
]);
export type Media = z.infer<typeof mediaSchema>;

export const questionSchema = z.object({
  id,
  prompt: short,
  kind: z.enum(["single", "multiple", "order", "short"]),
  choices: z.array(z.object({ id, text: z.string().max(600) })).max(10),
});
export type Question = z.infer<typeof questionSchema>;

const base = { id, title, instructions: long, /** How much of the score it's worth, against the other tasks. */ weight: z.number().min(0).max(100) };
export const taskSchemas = {
  report: z.object({ ...base, type: z.literal("report"), reportTypeId: uuidOrEmpty, sections: z.array(reportSection).max(20), criteria: z.array(reportCriterion).max(20) }),
  /** Which forms are needed is an answer, so it's in the key. */
  forms: z.object({ ...base, type: z.literal("forms") }),
  /** Steps to choose from, right and wrong, in an order that says nothing. */
  procedure: z.object({ ...base, type: z.literal("procedure"), steps: z.array(z.object({ id, text: z.string().max(600) })).max(40) }),
  legal: z.object({ ...base, type: z.literal("legal"), askCases: z.boolean(), askAction: z.boolean() }),
  questions: z.object({ ...base, type: z.literal("questions"), questions: z.array(questionSchema).max(30) }),
} as const;
export const taskSchema = z.discriminatedUnion("type", [taskSchemas.report, taskSchemas.forms, taskSchemas.procedure, taskSchemas.legal, taskSchemas.questions]);
export type Task = z.infer<typeof taskSchema>;
export type TaskOf<T extends TaskType> = Extract<Task, { type: T }>;

export const contentSchema = z.object({
  /** What the trainee is told before they look at anything: who they are and what they were sent to. */
  briefing: long,
  media: mediaSchema.nullable(),
  /** The facts in writing. With a video, anything it doesn't show. */
  narrative: long,
  exhibits: z.array(z.object({ id, title: z.string().trim().max(160), body: long })).max(20),
  tasks: z.array(taskSchema).max(8, "A scenario can have at most 8 tasks."),
});
export type ScenarioContent = z.infer<typeof contentSchema>;

// ---------------------------------------------------------------------------------------------
// Keys (staff only)
// ---------------------------------------------------------------------------------------------
export const formAnswers = z.object({
  id,
  formId: uuidOrEmpty,
  formVersionId: uuidOrEmpty,
  /** Why this situation needs the form. */
  why: short,
  fields: keySchemas.form_practice.shape.fields,
});
export type FormAnswers = z.infer<typeof formAnswers>;
const offense = z.object({
  id,
  sectionId: uuidOrEmpty,
  degree: z.string().trim().max(200),
  /** Not required: it fits the facts too, so choosing it or not are both right. */
  required: z.boolean(),
  reasoning: short,
});

export const taskKeySchemas = {
  report: z.object({
    type: z.literal("report"),
    /** One good report, by section id. */
    model: z.record(z.string(), long),
    /** What the report has to have for full points on each criterion, by criterion id. */
    lookFor: z.record(z.string(), short),
  }),
  /** `none`: the right answer is that this call needs no form. */
  forms: z.object({ type: z.literal("forms"), none: z.boolean(), forms: z.array(formAnswers).max(10) }),
  procedure: z.object({
    type: z.literal("procedure"),
    procedureId: uuidOrEmpty,
    /** Step ids in the right order. The others don't belong. */
    correct: z.array(id).max(40),
    /** Whether the order counts. */
    ordered: z.boolean(),
    /** Why a step belongs where it does, or doesn't, by step id. */
    why: z.record(z.string(), short),
  }),
  legal: z.object({
    type: z.literal("legal"),
    offenses: z.array(offense).max(20),
    /** Statutes people reach for by mistake. */
    wrong: z.array(z.object({ id, sectionId: uuidOrEmpty, why: short })).max(20),
    cases: z.array(z.object({ id, caseId: uuidOrEmpty, required: z.boolean(), application: short })).max(20),
    action: short,
  }),
  questions: z.object({
    type: z.literal("questions"),
    /** By question id. `correct` is choice ids, in order for ordering questions; `model` is for short answers. */
    answers: z.record(z.string(), z.object({ correct: z.array(z.string().max(40)).max(10), explanation: short, model: short })),
  }),
} as const;
export const taskKeySchema = z.discriminatedUnion("type", [taskKeySchemas.report, taskKeySchemas.forms, taskKeySchemas.procedure, taskKeySchemas.legal, taskKeySchemas.questions]);
export type TaskKey = z.infer<typeof taskKeySchema>;
export type TaskKeyOf<T extends TaskType> = Extract<TaskKey, { type: T }>;

export const keysSchema = z.object({
  /** What's said and done in the video. Reviewers and AI read it; trainees watch the video. */
  transcript: z.string().max(60_000),
  timeline: z.array(z.object({ id, at: seconds, text: short })).max(100),
  /** For whoever reviews the work: what the law and policy call for here, and why. Cites sources as [[law:3f2a9c1b]]. */
  guide: long,
  tasks: z.record(z.string(), taskKeySchema),
});
export type ScenarioKeys = z.infer<typeof keysSchema>;
export type Scenario = { content: ScenarioContent; keys: ScenarioKeys };
export const scenarioSchema = z
  .object({ content: contentSchema, keys: keysSchema })
  .refine((s) => new Set(s.content.tasks.map((t) => t.id)).size === s.content.tasks.length, "Two tasks have the same id.");

// ---------------------------------------------------------------------------------------------
// Making and cleaning
// ---------------------------------------------------------------------------------------------
export const EMPTY_CONTENT: ScenarioContent = { briefing: "", media: null, narrative: "", exhibits: [], tasks: [] };
export const EMPTY_KEYS: ScenarioKeys = { transcript: "", timeline: [], guide: "", tasks: {} };

/** A new draft is stored as {}; fill in the rest. */
export const readContent = (raw: unknown): ScenarioContent => ({ ...EMPTY_CONTENT, ...(raw as Partial<ScenarioContent> | null) });
export const readKeys = (raw: unknown): ScenarioKeys => ({ ...EMPTY_KEYS, ...(raw as Partial<ScenarioKeys> | null) });

export const DEFAULT_WEIGHTS: Record<TaskType, number> = { report: 40, forms: 20, procedure: 10, legal: 20, questions: 10 };

/** Used when the agency has no report type that fits. */
export const PLAIN_REPORT: { sections: ReportSection[]; criteria: ReportCriterion[] } = {
  sections: [{ id: "narrative", title: "Narrative", guidance: "What happened, in the order it happened.", required: true }],
  criteria: [
    { id: "facts", title: "Complete and accurate", description: "Includes every fact that matters and nothing that isn't in the scenario.", points: 10 },
    { id: "legal", title: "Supports the decision", description: "States the facts that justify what the officer did.", points: 10 },
    { id: "policy", title: "Follows policy", description: "Documents what agency policy requires.", points: 10 },
    { id: "writing", title: "Clear and professional", description: "First person, past tense, in order, with plain words and correct grammar.", points: 5 },
  ],
};

export const emptyKey = <T extends TaskType>(type: T): TaskKeyOf<T> => {
  const all: { [K in TaskType]: TaskKeyOf<K> } = {
    report: { type: "report", model: {}, lookFor: {} },
    forms: { type: "forms", none: false, forms: [] },
    procedure: { type: "procedure", procedureId: "", correct: [], ordered: true, why: {} },
    legal: { type: "legal", offenses: [], wrong: [], cases: [], action: "" },
    questions: { type: "questions", answers: {} },
  };
  return all[type];
};

export function emptyTask(type: TaskType): { task: Task; key: TaskKey } {
  const own = { id: newBlockId(), title: "", instructions: "", weight: DEFAULT_WEIGHTS[type] };
  const tasks: { [K in TaskType]: TaskOf<K> } = {
    report: { ...own, type: "report", reportTypeId: "", ...structuredClone(PLAIN_REPORT) },
    forms: { ...own, type: "forms" },
    procedure: { ...own, type: "procedure", steps: [] },
    legal: { ...own, type: "legal", askCases: true, askAction: true },
    questions: { ...own, type: "questions", questions: [] },
  };
  return { task: tasks[type], key: emptyKey(type) };
}

/** A task's answers, even if they're missing or of another kind. */
export const keyOf = <T extends TaskType>(keys: ScenarioKeys, task: { id: string; type: T }): TaskKeyOf<T> => {
  const key = keys.tasks[task.id];
  return (key?.type === task.type ? key : emptyKey(task.type)) as TaskKeyOf<T>;
};

/** Sorts things by their random ids: a shuffle that stays the same on every save and never gives away `right`. */
function hideOrder<T extends { id: string }>(items: T[], right: string[]): T[] {
  const sorted = [...items].sort((a, b) => a.id.localeCompare(b.id));
  const shown = sorted.filter((i) => right.includes(i.id)).map((i) => i.id);
  return shown.length > 1 && shown.every((x, i) => x === right[i]) ? sorted.reverse() : sorted;
}

/** Cleans a scenario before it's stored: one key for every task, and orders that don't give answers away. */
export function tidyScenario({ content, keys }: Scenario): Scenario {
  const taskKeys: Record<string, TaskKey> = {};
  const tasks = content.tasks.map((task): Task => {
    const key = keyOf(keys, task);
    taskKeys[task.id] = key;
    if (task.type === "procedure" && key.type === "procedure") {
      const steps = task.steps.filter((s) => s.text.trim());
      const correct = key.correct.filter((c) => steps.some((s) => s.id === c));
      taskKeys[task.id] = { ...key, correct, why: pick(key.why, steps) };
      return { ...task, steps: hideOrder(steps, correct) };
    }
    if (task.type === "questions" && key.type === "questions") {
      taskKeys[task.id] = { ...key, answers: pick(key.answers, task.questions) };
      return { ...task, questions: task.questions.map((q) => (q.kind === "order" ? { ...q, choices: hideOrder(q.choices, key.answers[q.id]?.correct ?? []) } : q.kind === "short" ? { ...q, choices: [] } : q)) };
    }
    if (task.type === "report" && key.type === "report") {
      taskKeys[task.id] = { ...key, model: pick(key.model, task.sections), lookFor: pick(key.lookFor, task.criteria) };
    }
    if (key.type === "forms") {
      taskKeys[task.id] = { ...key, none: key.none && key.forms.length === 0, forms: key.forms.map((f) => ({ ...f, fields: f.fields.map((x) => ({ ...x, expected: x.expected.map((e) => e.trim()).filter(Boolean) })) })) };
    }
    return task;
  });
  return { content: { ...content, tasks }, keys: { ...keys, tasks: taskKeys } };
}

const pick = <T>(record: Record<string, T>, items: { id: string }[]): Record<string, T> => Object.fromEntries(items.flatMap((i) => (record[i.id] === undefined ? [] : [[i.id, record[i.id]]])));

// ---------------------------------------------------------------------------------------------
// What a scenario relies on, as lesson blocks
// ---------------------------------------------------------------------------------------------
/**
 * Lessons already know how to record their sources, load what they show and notice what's gone from the
 * library. Writing a scenario's answers as blocks lets it use the same code. A block's id starts with its
 * task's id.
 */
export function asBlocks({ content, keys }: Scenario): LessonContent {
  const blocks: Block[] = [{ id: "guide", type: "text", title: "", body: keys.guide }];
  const blockKeys: LessonContent["keys"] = {};
  for (const task of content.tasks) {
    const key = keyOf(keys, task);
    const law = (sourceId: string) => blocks.push({ id: `${task.id}:${blocks.length}`, type: "authority", title: "", kind: "law", sourceId, note: "" });
    if (key.type === "legal") {
      for (const o of key.offenses) law(o.sectionId);
      for (const w of key.wrong) law(w.sectionId);
      for (const c of key.cases) blocks.push({ id: `${task.id}:${blocks.length}`, type: "authority", title: "", kind: "case", sourceId: c.caseId, note: "" });
    }
    if (key.type === "procedure" && key.procedureId) blocks.push({ id: `${task.id}:${blocks.length}`, type: "procedure", title: "", procedureId: key.procedureId, note: "" });
    if (key.type === "forms") {
      for (const f of key.forms) {
        const blockId = `${task.id}:${f.id}`;
        blocks.push({ id: blockId, type: "form_practice", title: "", formId: f.formId, formVersionId: f.formVersionId, instructions: "", facts: "" });
        blockKeys[blockId] = { type: "form_practice", fields: f.fields };
      }
    }
  }
  return { blocks, keys: blockKeys };
}

/** The scenario's words, where an answer has to come from. */
export function factTexts({ content, keys }: Scenario): { label: string; text: string }[] {
  return [
    { label: "the briefing", text: content.briefing },
    { label: "the facts", text: content.narrative },
    ...content.exhibits.map((e) => ({ label: e.title || "an exhibit", text: e.body })),
    { label: "the transcript", text: content.media ? keys.transcript : "" },
    { label: "the timeline", text: content.media ? keys.timeline.map((t) => t.text).join("\n") : "" },
  ].filter((t) => t.text.trim());
}

// ---------------------------------------------------------------------------------------------
// Problems
// ---------------------------------------------------------------------------------------------
/** taskId null: something about the facts. */
export type ScenarioProblem = { taskId: string | null; message: string };

const missing = (s: string) => s.trim() === "";

/** What still has to be filled in before a scenario can be published. */
export function scenarioProblems({ content, keys }: Scenario): ScenarioProblem[] {
  const out: ScenarioProblem[] = [];
  const facts = (message: string) => out.push({ taskId: null, message });
  if (missing(content.briefing)) facts("Write the briefing: who the trainee is, and what they were sent to.");
  const { media } = content;
  if (media?.type === "youtube" && !media.youtubeId) facts("Add a YouTube link, or take the video out.");
  if (media?.type === "footage" && !media.videoId) facts("Choose the footage, or take the video out.");
  if (media && media.start != null && media.end != null && media.end <= media.start) facts("The video has to end after it starts.");
  if (!media && missing(content.narrative)) facts("Write the facts, or add a video.");
  for (const e of content.exhibits) if (missing(e.title) || missing(e.body)) facts("Every exhibit needs a name and its text.");
  if (content.tasks.length === 0) facts("Add at least one task.");
  else if (content.tasks.every((t) => t.weight === 0)) facts("At least one task has to count toward the score.");

  for (const task of content.tasks) {
    const say = (message: string) => out.push({ taskId: task.id, message });
    const key = keyOf(keys, task);
    switch (task.type) {
      case "report":
        if (!task.sections.length || task.sections.some((s) => missing(s.title))) say("Give the report at least one section, each with a name.");
        if (!task.criteria.some((c) => c.points > 0) || task.criteria.some((c) => missing(c.title))) say("Add what it's graded on, each with a name and points.");
        break;
      case "forms": {
        const { forms, none } = key.type === "forms" ? key : emptyKey("forms");
        if (!forms.length && !none) say("Choose the forms this situation needs, or say that it needs none.");
        if (new Set(forms.map((f) => f.formId)).size < forms.length) say("The same form is listed twice.");
        for (const f of forms) {
          if (!f.formVersionId) say("Choose a published form.");
          else if (!f.fields.length) say("Give the answer for at least one cell of each form.");
        }
        break;
      }
      case "procedure": {
        const correct = key.type === "procedure" ? key.correct : [];
        if (task.steps.filter((s) => !missing(s.text)).length < 2) say("Add at least two steps to choose from.");
        else if (!correct.length) say("Mark the steps that belong.");
        break;
      }
      case "legal": {
        const k = key.type === "legal" ? key : emptyKey("legal");
        if (!k.offenses.length && !k.cases.length && missing(k.action)) say("Give the statutes, the cases or the right action.");
        if ([...k.offenses, ...k.wrong].some((o) => !o.sectionId)) say("Choose every statute.");
        if (k.cases.some((c) => !c.caseId)) say("Choose every case.");
        const listed = [...k.offenses, ...k.wrong].map((o) => o.sectionId).filter(Boolean);
        if (new Set(listed).size < listed.length) say("The same statute is listed twice.");
        if (task.askCases && !k.cases.length) say("Add the cases that control this, or don't ask for cases.");
        if (task.askAction && missing(k.action)) say("Say what the officer should do, or don't ask for it.");
        break;
      }
      case "questions": {
        if (!task.questions.length) say("Add a question.");
        const answers = key.type === "questions" ? key.answers : {};
        task.questions.forEach((q, i) => {
          const n = `Question ${i + 1}`;
          const ids = new Set(q.choices.map((c) => c.id));
          const correct = (answers[q.id]?.correct ?? []).filter((c) => ids.has(c));
          if (missing(q.prompt)) say(`${n} needs its text.`);
          if (q.kind === "short") {
            if (missing(answers[q.id]?.model ?? "")) say(`${n} needs a model answer.`);
          } else if (q.choices.length < 2 || q.choices.some((c) => missing(c.text))) say(`${n} needs at least two choices, all filled in.`);
          else if (q.kind === "single" && correct.length !== 1) say(`${n}: mark the one right answer.`);
          else if (q.kind === "multiple" && correct.length === 0) say(`${n}: mark every right answer.`);
          else if (q.kind === "order" && correct.length !== q.choices.length) say(`${n}: put every step in order.`);
        });
        break;
      }
    }
  }
  return out;
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Rough time a careful trainee needs, in minutes, rounded to five. */
export function scenarioMinutes({ content, keys }: Scenario): number {
  let minutes = [content.briefing, content.narrative, ...content.exhibits.map((e) => e.body)].reduce((n, t) => n + words(t), 0) / 180;
  if (content.media) minutes += content.media.end != null ? ((content.media.end - (content.media.start ?? 0)) / 60) * 1.5 : 8;
  for (const task of content.tasks) {
    const key = keyOf(keys, task);
    if (task.type === "report") minutes += 20 + task.sections.length * 3;
    if (key.type === "forms") minutes += key.forms.reduce((n, f) => n + 3 + f.fields.length * 0.4, 0);
    if (task.type === "procedure") minutes += 2 + task.steps.length * 0.4;
    if (task.type === "legal") minutes += 12;
    if (task.type === "questions") minutes += task.questions.reduce((n, q) => n + (q.kind === "short" ? 3 : 0.75), 0);
  }
  return Math.max(5, Math.round(minutes / 5) * 5);
}
