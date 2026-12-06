// What a trainee does in a scenario: their unfinished work and what they hand in. Pure, used in the
// browser and on the server.

import { z } from "zod";
import type { Task, TaskType } from "./content";

export const MAX_REPORT_CHARS = 40_000;
export const MAX_ANSWER_CHARS = 8_000;

const ref = z.string().max(60);
const answer = z.string().max(MAX_ANSWER_CHARS, "One of your answers is too long.");
const values = z.record(z.string().max(63), z.union([z.string().max(10_000), z.boolean()]));

export const responseSchemas = {
  /** By section id. */
  report: z.object({ type: z.literal("report"), sections: z.record(ref, z.string().max(MAX_REPORT_CHARS, "Your report is too long.")) }),
  /** The forms the trainee filled in, in the order they added them. */
  forms: z.object({
    type: z.literal("forms"),
    forms: z.array(z.object({ formId: ref, versionId: ref, values })).max(20),
    noFormsNeeded: z.boolean().optional(),
  }),
  /** Step ids, in the order the trainee would do them. */
  procedure: z.object({ type: z.literal("procedure"), steps: z.array(ref).max(40) }),
  legal: z.object({
    type: z.literal("legal"),
    offenses: z.array(z.object({ sectionId: ref, degree: z.string().max(200), reasoning: answer })).max(15),
    cases: z.array(z.object({ caseId: ref, application: answer })).max(15),
    action: answer,
  }),
  questions: z.object({ type: z.literal("questions"), choices: z.record(ref, z.array(ref).max(10)), text: z.record(ref, answer) }),
} as const;
export const responseSchema = z.discriminatedUnion("type", [responseSchemas.report, responseSchemas.forms, responseSchemas.procedure, responseSchemas.legal, responseSchemas.questions]);
export type TaskResponse = z.infer<typeof responseSchema>;
export type ResponseOf<T extends TaskType> = Extract<TaskResponse, { type: T }>;

export const workSchema = z.object({
  tasks: z.record(ref, responseSchema),
  /** The trainee's own notes, with a place in the video. They aren't graded. */
  notes: z.array(z.object({ id: ref, at: z.number().min(0).max(86_400).nullable(), text: z.string().max(2_000) })).max(200),
});
export type Work = z.infer<typeof workSchema>;
export type VideoNote = Work["notes"][number];

/** Stored work, however little of it there is. Anything that doesn't fit is dropped rather than losing the rest. */
export function readWork(raw: unknown): Work {
  const w = (raw ?? {}) as { tasks?: Record<string, unknown>; notes?: unknown };
  const tasks = Object.fromEntries(Object.entries(w.tasks ?? {}).flatMap(([k, v]) => {
    const parsed = responseSchema.safeParse(v);
    return parsed.success ? [[k, parsed.data]] : [];
  }));
  return { tasks, notes: workSchema.shape.notes.safeParse(w.notes).data ?? [] };
}

const blank: { [K in TaskType]: ResponseOf<K> } = {
  report: { type: "report", sections: {} },
  forms: { type: "forms", forms: [] },
  procedure: { type: "procedure", steps: [] },
  legal: { type: "legal", offenses: [], cases: [], action: "" },
  questions: { type: "questions", choices: {}, text: {} },
};

export const responseOf = <T extends TaskType>(work: Work, task: { id: string; type: T }): ResponseOf<T> => {
  const r = work.tasks[task.id];
  return (r?.type === task.type ? r : blank[task.type]) as ResponseOf<T>;
};

const empty = (s: string | undefined) => !s?.trim();

/** What a trainee hasn't done yet in a task, to ask about before they hand in. */
export function unfinished(task: Task, work: Work, forms: { versionId: string; name: string }[] | null): string[] {
  const r = responseOf(work, task);
  switch (task.type) {
    case "report": {
      const left = task.sections.filter((s) => s.required && r.type === "report" && empty(r.sections[s.id]));
      return left.map((s) => `${s.title} is empty`);
    }
    case "forms": {
      if (r.type !== "forms") return [];
      const filled = r.forms.filter((f) => Object.values(f.values).some((v) => v !== "" && v !== false));
      if (forms) return forms.filter((f) => !filled.some((x) => x.versionId === f.versionId)).map((f) => `${f.name} is empty`);
      if (r.forms.length === 0) return r.noFormsNeeded ? [] : ["Choose a form or indicate that none is needed"];
      return filled.length === r.forms.length ? [] : ["A selected form is empty"];
    }
    case "procedure":
      return r.type === "procedure" && r.steps.length === 0 ? ["No steps chosen"] : [];
    case "legal": {
      if (r.type !== "legal") return [];
      return [
        r.offenses.length === 0 && "No statutes chosen",
        r.offenses.some((o) => empty(o.reasoning)) && "A statute has no explanation",
        task.askCases && r.cases.length === 0 && "No cases chosen",
        task.askAction && empty(r.action) && "No action given",
      ].filter((x): x is string => !!x);
    }
    case "questions": {
      if (r.type !== "questions") return [];
      const left = task.questions.filter((q) => (q.kind === "short" ? empty(r.text[q.id]) : !r.choices[q.id]?.length)).length;
      return left ? [`${left} ${left === 1 ? "question isn't" : "questions aren't"} answered`] : [];
    }
  }
}

/** The words a trainee wrote for one thing that was checked, or null when it wasn't something written. */
export function writtenAnswer(task: Task, item: string, work: Work): string | null {
  const [kind, id = ""] = item.split(":");
  if (task.type === "legal") {
    const r = responseOf(work, task);
    if (kind === "reasoning") return r.offenses.find((o) => o.sectionId === id)?.reasoning ?? "";
    if (kind === "application") return r.cases.find((c) => c.caseId === id)?.application ?? "";
    return kind === "action" ? r.action : null;
  }
  if (task.type === "questions" && task.questions.find((q) => q.id === id)?.kind === "short") return responseOf(work, task).text[id] ?? "";
  return null;
}
