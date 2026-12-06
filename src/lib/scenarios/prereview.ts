// What AI reads of handed-in work before a reviewer does, and where its comments go. Nothing it says is taken
// on trust: a comment whose quote isn't in the trainee's own words is dropped. Pure, so it can be unit-tested.

import { z } from "zod";
import { locateQuote } from "@/lib/learn/generate";
import type { Task } from "./content";
import { answerLabel, textOf, type CommentCategory, type Names } from "./review";
import type { NewComment } from "./types";
import { responseOf, type Work } from "./work";

const MAX_COMMENTS = 10;

/** Whether a statute or form is the right one is checked elsewhere, so those aren't here. */
const AI_CATEGORIES = ["praise", "facts", "writing", "case_law", "policy", "procedure", "forms", "other"] as const satisfies readonly CommentCategory[];

export const prereviewSchema = z.object({
  comments: z.array(z.object({ passage: z.number().int(), quote: z.string(), category: z.enum(AI_CATEGORIES), comment: z.string() })),
});
export type PrereviewOutput = z.infer<typeof prereviewSchema>;

export type Passage = {
  taskId: string;
  target: string;
  label: string;
  text: string;
  /** Written in the trainee's own words, so a comment can point at some of them. */
  quotable: boolean;
};

/** Everything the trainee wrote or chose, piece by piece. What they left empty isn't in it. */
export function passages(tasks: Task[], work: Work, names: Names): Passage[] {
  return tasks
    .flatMap((task): Passage[] => {
      const written = (target: string, label: string): Passage => ({ taskId: task.id, target, label, text: textOf(task, target, work) ?? "", quotable: true });
      switch (task.type) {
        case "report":
          return task.sections.map((s) => written(`section:${s.id}`, `Report, ${s.title}`));
        case "forms": {
          const r = responseOf(work, task);
          if (r.forms.length === 0 && r.noFormsNeeded) return [{ taskId: task.id, target: "", label: "Forms", text: "No form is needed", quotable: false }];
          return r.forms.flatMap((f) =>
            Object.entries(f.values).map(([cell, value]) => {
              const target = `form:${f.formId}:${cell}`;
              return { taskId: task.id, target, label: answerLabel(task, target, work, names) ?? cell, text: value === true ? "Ticked" : value === false ? "" : value, quotable: false };
            }),
          );
        }
        case "procedure": {
          const steps = responseOf(work, task).steps.flatMap((id) => task.steps.find((s) => s.id === id)?.text ?? []);
          return [{ taskId: task.id, target: "", label: "Steps they would take, in order", text: steps.map((s, i) => `${i + 1}. ${s}`).join("\n"), quotable: false }];
        }
        case "legal": {
          const r = responseOf(work, task);
          return [
            ...r.offenses.flatMap((o) => [
              { taskId: task.id, target: `offense:${o.sectionId}`, label: "Statute they chose", text: [names.laws[o.sectionId] ?? "A statute", o.degree].filter(Boolean).join(", "), quotable: false },
              written(`reasoning:${o.sectionId}`, `How the facts meet ${names.laws[o.sectionId] ?? "it"}`),
            ]),
            ...r.cases.map((c) => written(`application:${c.caseId}`, `How ${names.cases[c.caseId] ?? "the case"} applies`)),
            written("action", "What the officer should do"),
          ];
        }
        case "questions":
          return task.questions.filter((q) => q.kind === "short").map((q) => written(`question:${q.id}`, q.prompt));
      }
    })
    .filter((p) => p.text.trim());
}

/** AI's comments with their places in the work. */
export function placeComments(given: Passage[], output: PrereviewOutput): NewComment[] {
  const placed: NewComment[] = [];
  for (const c of output.comments) {
    const passage = given[c.passage - 1];
    const body = c.comment.trim().slice(0, 2_000);
    if (!passage || !body || placed.length === MAX_COMMENTS) continue;
    const at = { task_id: passage.taskId, target: passage.target, category: c.category, body };
    if (!passage.quotable || !c.quote.trim()) {
      placed.push({ ...at, start_at: null, end_at: null, quote: "" });
      continue;
    }
    const quote = locateQuote(passage.text, c.quote);
    if (!quote || quote.length > 4_000) continue;
    const start = passage.text.indexOf(quote);
    if (placed.some((p) => p.target === at.target && p.task_id === at.task_id && p.start_at === start && p.quote === quote)) continue;
    placed.push({ ...at, start_at: start, end_at: start + quote.length, quote });
  }
  return placed;
}
