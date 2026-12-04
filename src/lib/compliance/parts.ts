// Lays a lesson or scenario out in parts for checking: everything trainees see, and the answers they don't.
// Also puts a fix back where the words came from. Pure, used in the browser and on the server.

import { BLOCK_LABELS, type Block, type BlockKey, type FormFieldKey, type LessonContent } from "@/lib/learn/blocks";
import type { LessonForm, LessonLibrary } from "@/lib/learn/types";
import { TASK_LABELS, keyOf, type Scenario, type Task } from "@/lib/scenarios/content";

export type Part = { /** The block or task. For a scenario also "facts" and "guide". */ id: string; label: string; text: string };

type Named = Pick<LessonLibrary, "laws" | "cases" | "forms" | "procedures">;
const lines = (...items: (string | false | null | undefined)[]) => items.filter((x): x is string => !!x && !!x.trim()).join("\n\n");
const listed = (title: string, items: string[]) => (items.length ? `${title}\n${items.map((i) => `- ${i}`).join("\n")}` : "");

function formAnswers(fields: FormFieldKey[], form: LessonForm | undefined): string {
  const label = (key: string) => form?.fields.find((f) => f.key === key)?.label ?? key;
  return listed(
    "Right answers, cell by cell:",
    fields.map((f) => `${label(f.fieldKey)}: ${f.blank ? "leave empty" : f.expected.join(" / ")}${f.explanation ? ` (${f.explanation})` : ""}`),
  );
}

const authorityName = (library: Named, kind: "law" | "case", id: string) => {
  const law = library.laws[id];
  const found = library.cases[id];
  return kind === "law" ? (law ? `${law.citation} ${law.heading}`.trim() : "a statute that's gone from the library") : found ? [found.name, found.citation].filter(Boolean).join(", ") : "a case that's gone from the library";
};

function blockText(block: Block, key: BlockKey | undefined, library: Named): string {
  switch (block.type) {
    case "text":
      return block.body;
    case "authority":
      return lines(`Shows ${authorityName(library, block.kind, block.sourceId)}, as it is in the library.`, block.note);
    case "worked_example":
      return lines(block.intro, `The model report:\n${block.text}`, listed("Notes on it:", block.notes.map((n) => `On "${n.quote}": ${n.note}`)));
    case "fix_it": {
      const k = key?.type === "fix_it" ? key : null;
      return lines(
        block.instructions,
        block.facts && `What happened:\n${block.facts}`,
        `The report with mistakes put in ON PURPOSE for the trainee to find:\n${block.flawed}`,
        k && listed("The mistakes, and how to fix them:", k.issues.map((i) => `${i.quote ? `"${i.quote}": ` : ""}${i.problem} Fix: ${i.fix}`)),
        k && `The corrected report:\n${k.corrected}`,
      );
    }
    case "practice": {
      const k = key?.type === "practice" ? key : null;
      return lines(block.instructions, block.facts && `The facts:\n${block.facts}`, k && listed("It's judged on:", k.criteria.map((c) => c.text)), k && `The model answer:\n${k.modelAnswer}`);
    }
    case "knowledge_check": {
      const k = key?.type === "knowledge_check" ? key : null;
      return lines(
        ...block.questions.map((q, i) => {
          const answer = k?.answers[q.id];
          const text = (id: string) => q.choices.find((c) => c.id === id)?.text ?? "";
          const right = (answer?.correct ?? []).map(text).filter(Boolean);
          const wrong = q.choices.filter((c) => !answer?.correct.includes(c.id)).map((c) => c.text);
          return lines(`Question ${i + 1}: ${q.prompt}`, q.kind === "order" ? `Right order: ${right.join(" → ")}` : `Right: ${right.join(" | ")}`, wrong.length > 0 && `Wrong on purpose: ${wrong.join(" | ")}`, answer?.explanation && `Explanation: ${answer.explanation}`);
        }),
      );
    }
    case "form_walkthrough": {
      const form = library.forms[block.formVersionId];
      const label = (cell: string) => form?.fields.find((f) => f.key === cell)?.label ?? cell;
      return lines(`Fills in the form "${form?.name ?? "gone from the library"}".`, block.facts && `The facts:\n${block.facts}`, listed("Cell by cell:", block.steps.map((s) => `${label(s.fieldKey)}: ${s.value}. ${s.why}`)));
    }
    case "form_practice": {
      const form = library.forms[block.formVersionId];
      return lines(`The trainee fills in the form "${form?.name ?? "gone from the library"}".`, block.instructions, block.facts && `The facts:\n${block.facts}`, key?.type === "form_practice" && formAnswers(key.fields, form));
    }
    case "procedure": {
      const p = library.procedures[block.procedureId];
      return lines(`Shows the department's procedure "${p?.title ?? "gone from the library"}".`, block.note);
    }
    case "clip":
      return lines("A YouTube clip.", block.caption);
  }
}

export function lessonParts({ blocks, keys }: LessonContent, library: Named): Part[] {
  return blocks
    .map((block, i): Part => ({ id: block.id, label: `Block ${i + 1}, ${block.title || BLOCK_LABELS[block.type]}`, text: lines(block.title, blockText(block, keys[block.id], library)) }))
    .filter((p) => p.text.trim());
}

function taskText(task: Task, { keys }: Scenario, library: Named): string {
  switch (task.type) {
    case "report": {
      const key = keyOf(keys, task);
      return lines(
        listed("Sections of the report:", task.sections.map((s) => `${s.title}${s.guidance ? `: ${s.guidance}` : ""}`)),
        listed("It's graded on:", task.criteria.map((c) => `${c.title} (${c.points} points): ${c.description}${key.lookFor[c.id] ? ` Full points need: ${key.lookFor[c.id]}` : ""}`)),
        task.sections.some((s) => key.model[s.id]?.trim()) && `The model report:\n${task.sections.map((s) => `${s.title}\n${key.model[s.id] ?? ""}`).join("\n\n")}`,
      );
    }
    case "forms": {
      const key = keyOf(keys, task);
      if (key.none) return "The right answer is that this call needs no form.";
      return lines(...key.forms.map((f) => lines(`Needs the form "${library.forms[f.formVersionId]?.name ?? "gone from the library"}": ${f.why}`, formAnswers(f.fields, library.forms[f.formVersionId]))));
    }
    case "procedure": {
      const key = keyOf(keys, task);
      const step = (id: string) => `${task.steps.find((s) => s.id === id)?.text ?? ""}${key.why[id] ? ` (${key.why[id]})` : ""}`;
      return lines(
        `${key.ordered ? "The right steps, in order" : "The right steps, in any order"}:\n${key.correct.map((id, i) => `${i + 1}. ${step(id)}`).join("\n")}`,
        listed("Steps that don't belong, ON PURPOSE:", task.steps.filter((s) => !key.correct.includes(s.id)).map((s) => step(s.id))),
      );
    }
    case "legal": {
      const key = keyOf(keys, task);
      return lines(
        listed("Statutes that fit:", key.offenses.map((o) => `${authorityName(library, "law", o.sectionId)}${o.degree ? `, ${o.degree}` : ""}${o.required ? "" : " (not required)"}: ${o.reasoning}`)),
        listed("Statutes people choose by mistake, and why they're wrong:", key.wrong.map((w) => `${authorityName(library, "law", w.sectionId)}: ${w.why}`)),
        listed("Cases that control:", key.cases.map((c) => `${authorityName(library, "case", c.caseId)}: ${c.application}`)),
        key.action && `What the officer should do:\n${key.action}`,
      );
    }
    case "questions": {
      const key = keyOf(keys, task);
      return lines(
        ...task.questions.map((q, i) => {
          const answer = key.answers[q.id];
          if (q.kind === "short") return lines(`Question ${i + 1}: ${q.prompt}`, answer?.model && `Model answer: ${answer.model}`);
          const text = (id: string) => q.choices.find((c) => c.id === id)?.text ?? "";
          const wrong = q.choices.filter((c) => !answer?.correct.includes(c.id)).map((c) => c.text);
          return lines(`Question ${i + 1}: ${q.prompt}`, `Right${q.kind === "order" ? " order" : ""}: ${(answer?.correct ?? []).map(text).join(q.kind === "order" ? " → " : " | ")}`, wrong.length > 0 && `Wrong on purpose: ${wrong.join(" | ")}`, answer?.explanation && `Explanation: ${answer.explanation}`);
        }),
      );
    }
  }
}

export function scenarioParts(scenario: Scenario, library: Named): Part[] {
  const { content, keys } = scenario;
  const facts = (label: string, text: string): Part => ({ id: "facts", label, text });
  return [
    facts("Briefing", content.briefing),
    facts("Facts", content.narrative),
    ...content.exhibits.map((e) => facts(`Exhibit, ${e.title}`, e.body)),
    facts("Transcript of the video", content.media ? keys.transcript : ""),
    facts("Timeline of the video", content.media ? keys.timeline.map((t) => t.text).join("\n") : ""),
    ...content.tasks.map((task): Part => ({ id: task.id, label: task.title || TASK_LABELS[task.type], text: lines(task.instructions, taskText(task, scenario, library)) })),
    { id: "guide", label: "Reviewer's guide", text: keys.guide },
  ].filter((p) => p.text.trim());
}

// ---------------------------------------------------------------------------------------------
// Fixing
// ---------------------------------------------------------------------------------------------
/** The same value with words replaced wherever they are in its texts. Null: they aren't in any one text. */
function swap<T>(value: T, quote: string, replacement: string): T | null {
  let found = false;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      if (!v.includes(quote)) return v;
      found = true;
      return v.split(quote).join(replacement);
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  const next = walk(value) as T;
  return found ? next : null;
}

type Fix = { partId: string; quote: string; replacement: string };

/** A lesson with a finding's words replaced, in the block it's about and its answers. Null when they aren't there. */
export function fixLesson(content: LessonContent, { partId, quote, replacement }: Fix): LessonContent | null {
  const at = content.blocks.findIndex((b) => b.id === partId);
  if (at < 0 || !quote) return null;
  const next = swap({ block: content.blocks[at], key: content.keys[partId] }, quote, replacement);
  return next && { blocks: content.blocks.with(at, next.block), keys: next.key ? { ...content.keys, [partId]: next.key } : content.keys };
}

/** The same for a scenario. */
export function fixScenario({ content, keys }: Scenario, { partId, quote, replacement }: Fix): Scenario | null {
  if (!quote) return null;
  if (partId === "facts") {
    const { briefing, narrative, exhibits } = content;
    const next = swap({ briefing, narrative, exhibits, transcript: keys.transcript, timeline: keys.timeline }, quote, replacement);
    if (!next) return null;
    const { transcript, timeline, ...facts } = next;
    return { content: { ...content, ...facts }, keys: { ...keys, transcript, timeline } };
  }
  if (partId === "guide") {
    const guide = swap(keys.guide, quote, replacement);
    return guide === null ? null : { content, keys: { ...keys, guide } };
  }
  const at = content.tasks.findIndex((t) => t.id === partId);
  if (at < 0) return null;
  const next = swap({ task: content.tasks[at], key: keys.tasks[partId] }, quote, replacement);
  return next && { content: { ...content, tasks: content.tasks.with(at, next.task) }, keys: next.key ? { ...keys, tasks: { ...keys.tasks, [partId]: next.key } } : keys };
}
