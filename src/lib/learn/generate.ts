// What the AI returns when it plans a module or writes a lesson, and how that becomes a draft. Pure, so
// it can be unit-tested and its estimates used in the browser. Nothing the AI says is taken on trust:
// citations, quotes, form cells and answers are all checked against what it was given.

import { z } from "zod";
import { MODELS, estimateCostUsd } from "@/lib/ai/models";
import { isBlank, normalizeText, parseDate, parseNumber, parseTime } from "@/lib/forms/grade-field";
import type { FormField, ProcedureStep } from "@/lib/library/types";
import { keepCitations, makeRef, parseRef, type TutorSource } from "@/lib/tutor/refs";
import { PARTS, type Part } from "./recipe";
import { newBlockId, requiredBlocks, tidyContent, type Block, type BlockKey, type BlockType, type FormFieldKey, type LessonContent, type LessonKeys } from "./blocks";

export const MAX_INTENT_CHARS = 2_000;
export const MAX_INSTRUCTION_CHARS = 1_000;
export const MAX_PLANNED_LESSONS = 12;

/** Rough costs, shown before a run. The real cost is recorded against the agency's budget. */
export const PLAN_COST = estimateCostUsd(MODELS.lessonWriter, { inputTokens: 12_000, outputTokens: 4_000 });
export const LESSON_COST = estimateCostUsd(MODELS.lessonWriter, { inputTokens: 25_000, outputTokens: 10_000 });
export const BLOCK_COST = estimateCostUsd(MODELS.lessonWriter, { inputTokens: 25_000, outputTokens: 1_500 });

/** What the writer may use, gathered from the agency's library. */
export type PackForm = { ref: string; formId: string; versionId: string; name: string; description: string; fields: FormField[] };
export type PackProcedure = { ref: string; id: string; title: string; description: string; steps: ProcedureStep[] };
/** The agency's own report that the lesson has trainees write: its sections and what it's scored on. */
export type PackReport = { name: string; description: string; sections: { title: string; guidance: string }[]; criteria: { title: string; description: string }[] };
export type SourcePack = { sources: TutorSource[]; forms: PackForm[]; procedures: PackProcedure[]; report?: PackReport | null };

// ---------------------------------------------------------------------------------------------
// Planning a module
// ---------------------------------------------------------------------------------------------
export const planOutputSchema = z.object({
  title: z.string().describe("Short name for the module, e.g. Vehicle impounds"),
  description: z.string().describe("One or two sentences for trainees: what they'll be able to do after it"),
  category: z.string().describe("The category's ref, e.g. C2, or an empty string if none fits"),
  lessons: z.array(
    z.object({
      title: z.string(),
      summary: z.string().describe("One sentence for trainees"),
      brief: z
        .string()
        .describe(
          "Instructions for whoever writes the lesson: what to teach and in what order, which statutes, cases, policy passages, forms and procedures to use (by name, only from the lists), what the trainee practices, and what to leave to other lessons. 80 to 200 words.",
        ),
      parts: z
        .array(z.enum(PARTS))
        .describe("What goes in this lesson: law (statutes), cases, policy (and procedures), scenario (one call worked through), report (writing one), forms (filling one in). Only what its brief asks for."),
      objectives: z.array(z.string()).describe("Refs of the listed objectives this lesson teaches, e.g. O4. Empty if none fit."),
    }),
  ),
  gaps: z.array(z.string()).describe("Things the request needs that the agency's library doesn't cover, one short sentence each. Empty if nothing is missing."),
});
export type PlanOutput = z.infer<typeof planOutputSchema>;

const clip = (s: string, n: number) => s.trim().slice(0, n);
const oneLine = (s: string, n: number) => clip(s.replace(/\s+/g, " "), n);

export type ModulePlan = {
  title: string;
  description: string;
  categoryId: string | null;
  lessons: { title: string; summary: string; brief: string; parts: Part[]; objectiveIds: string[] }[];
  gaps: string[];
};

/** `categories` and `objectives` are by the refs the AI was given. */
export function toPlan(output: PlanOutput, categories: ReadonlyMap<string, string>, objectives: ReadonlyMap<string, string>): ModulePlan {
  return {
    title: oneLine(output.title, 160) || "New module",
    description: clip(output.description, 2000),
    categoryId: categories.get(output.category.trim().toUpperCase()) ?? null,
    lessons: output.lessons
      .map((l) => ({
        title: oneLine(l.title, 160),
        summary: clip(l.summary, 1000),
        brief: clip(l.brief, 6000),
        parts: PARTS.filter((p) => l.parts.includes(p)),
        objectiveIds: [...new Set(l.objectives.flatMap((o) => objectives.get(o.trim().toUpperCase()) ?? []))],
      }))
      .filter((l) => l.title)
      .slice(0, MAX_PLANNED_LESSONS),
    gaps: output.gaps.map((g) => oneLine(g, 400)).filter(Boolean).slice(0, 20),
  };
}

// ---------------------------------------------------------------------------------------------
// Writing a lesson
// ---------------------------------------------------------------------------------------------
/** Block types the AI can write. Clips need a person to pick the video. */
export const AI_BLOCK_TYPES = ["text", "authority", "procedure", "worked_example", "fix_it", "practice", "knowledge_check", "form_walkthrough", "form_practice"] as const;
export type AiBlockType = (typeof AI_BLOCK_TYPES)[number];
export const canRewrite = (type: BlockType): type is AiBlockType => (AI_BLOCK_TYPES as readonly string[]).includes(type);

/**
 * Every type of block has the same fields, and leaves the ones it doesn't use empty. A shape per type
 * would be clearer, but providers refuse it: the grammar that holds the model to it gets too large.
 * BLOCK_FIELDS says which fields each type uses.
 */
const aiBlock = z.object({
  type: z.enum(AI_BLOCK_TYPES),
  title: z.string().describe("Short heading. Empty if the block doesn't need one."),
  ref: z.string(),
  text: z.string().describe("Markdown. The only field that cites sources, as [[ref]]."),
  facts: z.string(),
  report: z.string(),
  points: z.array(z.object({ quote: z.string(), text: z.string(), fix: z.string() })),
  answer: z.string(),
  questions: z.array(
    z.object({
      prompt: z.string(),
      kind: z.enum(["single", "multiple", "order"]).describe("One right answer, several, or steps to put in order"),
      choices: z.array(z.string()).describe("For order, the steps in the right order; they're shuffled for the trainee"),
      correct: z.array(z.number().int()).describe("Numbers of the right choices, counting from 1. Empty for order."),
      explanation: z.string().describe("Why the right answer is right and the likely mistake is wrong. Refer to choices by what they say, never by number or place: their order changes."),
    }),
  ),
  cells: z.array(z.object({ field: z.string().describe("The cell's key"), answers: z.array(z.string()), blank: z.boolean(), explanation: z.string() })),
});
export type AiBlock = z.infer<typeof aiBlock>;
const NO_FIELDS: Omit<AiBlock, "type" | "title"> = { ref: "", text: "", facts: "", report: "", points: [], answer: "", questions: [], cells: [] };

export const BLOCK_FIELDS: Record<AiBlockType, string> = {
  text: "text = the teaching",
  authority: "ref = the statute or case, e.g. law:3f2a9c1b; text = what to look for in it",
  procedure: "ref = the procedure, e.g. P1; text = what to say about it",
  worked_example: "text = the situation and what to notice; report = the model report in plain paragraphs; points = notes, each with quote (4 to 15 words copied exactly from the report) and text (why they work)",
  fix_it:
    "text = instructions; facts = what actually happened, as the officer's notes; report = the report with problems; points = the problems, each with quote (words copied exactly from the report, or empty when something is missing), text (what's wrong) and fix; answer = the same report with every problem fixed and nothing else changed",
  practice: "text = what to write and roughly how long; facts = everything the trainee needs, as the officer's notes; points = the criteria, each with only text, and each something that can be checked from the writing alone; answer = a model answer",
  knowledge_check: "questions",
  form_walkthrough: "ref = the form, e.g. F1; facts = the example; cells = the steps in the form's order, each with field, one answer, and explanation (what goes here and why, from the agency's policy or guidance). For a cell that stays empty, set blank and explain why.",
  form_practice: "ref = the form, e.g. F1; text = instructions; facts = everything needed to fill it in; cells = the right answers, each with field, answers (every answer that should count as right), blank (true when a careful officer would leave the cell empty) and explanation (the fact the answer comes from)",
};

const gaps = z.array(z.string()).describe("Things the plan asks for that the sources don't support, so you left them out, and places where the sources contradict each other. One short sentence each, for training staff: name sources in words, never by ref. Empty if there are none.");
export const lessonOutputSchema = z.object({ blocks: z.array(aiBlock), gaps });
export const blockOutputSchema = z.object({ block: aiBlock, gaps });

/** The finished blocks of a lesson that was cut off while it was being written. The last one may be half done. */
export function finishedBlocks(partial: unknown): AiBlock[] {
  const blocks = (partial as { blocks?: unknown } | null)?.blocks;
  return Array.isArray(blocks) ? blocks.slice(0, -1).flatMap((b) => aiBlock.safeParse(b).data ?? []) : [];
}

/**
 * Finds a quote in a text whatever its spacing, case and quotation marks, and returns the text's own
 * words, or null if it isn't there.
 */
export function locateQuote(text: string, quote: string): string | null {
  const flat = (s: string) => {
    let out = "";
    const at: number[] = [];
    for (let i = 0; i < s.length; i++) {
      const c = /\s/.test(s[i]) ? " " : /[‘’]/.test(s[i]) ? "'" : /[“”]/.test(s[i]) ? '"' : /[‐-―]/.test(s[i]) ? "-" : s[i].toLowerCase();
      if (c === " " && (out === "" || out.endsWith(" "))) continue;
      // One character each, so positions still line up ("İ" lowercases to two).
      out += c[0];
      at.push(i);
    }
    return { out, at };
  };
  const wanted = flat(quote.trim().replace(/^["“'‘]+|["”'’]+$/g, "")).out.trim();
  if (!wanted) return null;
  const hay = flat(text);
  const start = hay.out.indexOf(wanted);
  return start < 0 ? null : text.slice(hay.at[start], hay.at[start + wanted.length - 1] + 1);
}

const TICKED = new Set(["true", "yes", "x", "checked", "ticked", "1"]);

/** An answer the way the form's cell stores it, or null if it can't go in that cell. */
export function cellValue(field: Pick<FormField, "field_type" | "options">, value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  const date = () => {
    const day = parseDate(text);
    return day === null ? null : new Date(day * 86_400_000).toISOString().slice(0, 10);
  };
  const time = () => {
    const minutes = parseTime(text);
    return minutes === null ? null : `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  };
  switch (field.field_type) {
    case "checkbox":
      return TICKED.has(normalizeText(text)) ? "true" : null;
    case "radio":
    case "select": {
      const same = (s: string) => normalizeText(s) === normalizeText(text);
      return (field.options.find((o) => o.value === text) ?? field.options.find((o) => same(o.value) || same(o.label)))?.value ?? null;
    }
    case "date":
      return date();
    case "time":
      return time();
    case "datetime": {
      const [d, t] = [date(), time()];
      return d && t ? `${d} ${t}` : null;
    }
    case "number": {
      const n = parseNumber(text);
      return n === null ? null : String(n);
    }
    default:
      return clip(text, 2000);
  }
}

/** Minutes a time may be off by when the form allows some leeway. */
const TIME_LEEWAY = 5;

export function newFieldKey(field: Pick<FormField, "key" | "field_type" | "grading_method">, expected: string[], explanation = ""): FormFieldKey {
  const timed = field.grading_method === "date_time_tolerance" && (field.field_type === "time" || field.field_type === "datetime");
  return { fieldKey: field.key, expected, blank: expected.length === 0, tolerance: timed ? TIME_LEEWAY : null, explanation };
}

type Built = { block: Block; key?: BlockKey };

/** Finds what a ref like P1 or F2 stands for, however it's dressed up ("[[P1]]", "procedure P1"), or by its name. */
export function byRef<T extends { ref: string }>(items: T[], ref: string, nameOf: (item: T) => string): T | undefined {
  const codes: string[] = ref.toUpperCase().match(/\b[PF]\d+\b/g) ?? [];
  return items.find((i) => codes.includes(i.ref)) ?? items.find((i) => normalizeText(nameOf(i)) === normalizeText(ref));
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Turns one AI block into a real one. Adds to `notes` whatever had to be dropped. */
export function buildBlock(ai: AiBlock, pack: SourcePack, notes: string[], random: () => number = Math.random): Built | null {
  const known = new Set(pack.sources.map((s) => s.ref));
  const name = oneLine(ai.title, 160);
  const say = (message: string) => notes.push(name ? `${name}: ${message}` : message.charAt(0).toUpperCase() + message.slice(1));
  const withCitations = (s: string) => {
    const { text, dropped } = keepCitations(clip(s, 20_000), known);
    if (dropped.length) say(`removed ${count(dropped.length, "citation")} of something that isn't in your library. Check that the text there is still supported.`);
    return text;
  };
  const plain = (s: string, n = 20_000) => keepCitations(clip(s, n), new Set()).text;
  const base = { id: newBlockId(), title: name };

  switch (ai.type) {
    case "text": {
      const body = withCitations(ai.text);
      return body ? { block: { ...base, type: "text", body } } : null;
    }
    case "authority": {
      const parsed = parseRef(ai.ref);
      const source = parsed && pack.sources.find((s) => s.ref === `${parsed.kind}:${parsed.prefix}`);
      if (!source || source.kind === "policy") {
        say("left out a statute or case that isn't in your library.");
        return null;
      }
      return { block: { ...base, type: "authority", kind: source.kind, sourceId: source.id, note: withCitations(ai.text) } };
    }
    case "procedure": {
      const procedure = byRef(pack.procedures, ai.ref, (p) => p.title);
      if (!procedure) {
        say("left out a procedure that isn't in your library.");
        return null;
      }
      return { block: { ...base, type: "procedure", procedureId: procedure.id, note: withCitations(ai.text) } };
    }
    case "worked_example": {
      const text = plain(ai.report);
      if (!text) return null;
      const placed = ai.points.flatMap((p) => {
        const quote = locateQuote(text, p.quote);
        const note = plain(p.text, 2000);
        return quote && note ? [{ id: newBlockId(), quote: clip(quote, 2000), note }] : [];
      });
      if (placed.length < ai.points.length) say(`left out ${count(ai.points.length - placed.length, "note")} that didn't match the example's words.`);
      return { block: { ...base, type: "worked_example", intro: withCitations(ai.text), text, notes: placed.slice(0, 40) } };
    }
    case "fix_it": {
      const flawed = plain(ai.report);
      const issues = ai.points
        .map((p) => ({ id: newBlockId(), quote: clip(locateQuote(flawed, p.quote) ?? "", 2000), problem: plain(p.text, 2000), fix: plain(p.fix, 2000) }))
        .filter((i) => i.problem)
        .slice(0, 40);
      if (!flawed || !issues.length) return null;
      return {
        block: { ...base, type: "fix_it", instructions: withCitations(ai.text), facts: plain(ai.facts), flawed },
        key: { type: "fix_it", issues, corrected: plain(ai.answer) },
      };
    }
    case "practice": {
      const criteria = ai.points.map((p) => ({ id: newBlockId(), text: plain(p.text, 2000) })).filter((c) => c.text).slice(0, 20);
      return {
        block: { ...base, type: "practice", instructions: withCitations(ai.text), facts: plain(ai.facts) },
        key: { type: "practice", criteria, modelAnswer: plain(ai.answer) },
      };
    }
    case "knowledge_check": {
      const answers: Extract<BlockKey, { type: "knowledge_check" }>["answers"] = {};
      const questions = ai.questions.slice(0, 20).flatMap((q) => {
        const choices = q.choices.slice(0, 10).map((text) => ({ id: newBlockId(), text: plain(text, 600) }));
        const right = q.kind === "order" ? choices.map((c) => c.id) : [...new Set(q.correct)].flatMap((n) => choices[n - 1]?.id ?? []);
        const prompt = plain(q.prompt, 2000);
        const usable = prompt && choices.length >= 2 && choices.every((c) => c.text) && (q.kind === "single" ? right.length === 1 : right.length > 0);
        if (!usable) return [];
        const id = newBlockId();
        answers[id] = { correct: right, explanation: plain(q.explanation, 2000) };
        return [{ id, prompt, kind: q.kind, choices: shuffled(choices, random) }];
      });
      if (questions.length < ai.questions.length) say(`left out ${count(ai.questions.length - questions.length, "question")} without a clear right answer.`);
      return questions.length ? { block: { ...base, type: "knowledge_check", questions }, key: { type: "knowledge_check", answers } } : null;
    }
    case "form_walkthrough":
    case "form_practice": {
      const form = byRef(pack.forms, ai.ref, (f) => f.name);
      if (!form) {
        say("left out an exercise on a form that isn't in your library.");
        return null;
      }
      const fields = new Map(form.fields.map((f) => [f.key, f]));
      const shared = { ...base, formId: form.formId, formVersionId: form.versionId, facts: plain(ai.facts) };
      const used = new Set<string>();
      const pick = (key: string) => {
        const field = fields.get(key.trim());
        if (!field || used.has(field.key)) return null;
        used.add(field.key);
        return field;
      };
      if (ai.type === "form_walkthrough") {
        const steps = ai.cells.flatMap((c) => {
          const field = pick(c.field);
          const given = c.blank ? "" : (c.answers[0] ?? "");
          const value = field && cellValue(field, given);
          // A step can also explain why a cell stays empty.
          if (!field || (value === null && !isBlank(given) && field.field_type !== "checkbox")) return [];
          return [{ id: newBlockId(), fieldKey: field.key, value: value ?? "", why: plain(c.explanation, 2000) }];
        });
        if (steps.length < ai.cells.length) say(`left out ${count(ai.cells.length - steps.length, "step")} that didn't fit the form's cells.`);
        return steps.length ? { block: { ...shared, type: "form_walkthrough", steps: steps.slice(0, 120) } } : null;
      }
      const keys = ai.cells.flatMap((a): FormFieldKey[] => {
        const field = pick(a.field);
        if (!field || field.grading_method === "not_graded") return [];
        const free = field.grading_method === "keywords";
        const expected = a.blank ? [] : [...new Set(a.answers.flatMap((e) => (free ? clip(e, 2000) : cellValue(field, e)) ?? []))].filter(Boolean);
        // An unticked box is an answer too; any other cell needs one, or to be meant to stay empty.
        if (!expected.length && !a.blank && field.field_type !== "checkbox") return [];
        return [newFieldKey(field, expected.slice(0, 20), plain(a.explanation, 2000))];
      });
      const wanted = ai.cells.filter((a) => fields.get(a.field.trim())?.grading_method !== "not_graded").length;
      if (keys.length < wanted) say(`left out ${count(wanted - keys.length, "answer")} that didn't fit the form's cells.`);
      return keys.length ? { block: { ...shared, type: "form_practice", instructions: withCitations(ai.text) }, key: { type: "form_practice", fields: keys.slice(0, 200) } } : null;
    }
  }
}

export function buildLesson(output: z.infer<typeof lessonOutputSchema>, pack: SourcePack, random: () => number = Math.random): { content: LessonContent; notes: string[] } {
  const notes = output.gaps.map((g) => oneLine(g, 500)).filter(Boolean);
  const blocks: Block[] = [];
  const keys: LessonKeys = {};
  for (const ai of output.blocks.slice(0, 40)) {
    const built = buildBlock(ai, pack, notes, random);
    if (!built) continue;
    blocks.push(built.block);
    if (built.key) keys[built.block.id] = built.key;
  }
  if (blocks.length && !requiredBlocks(blocks).length) notes.push("This lesson has no exercise, so trainees would only read it. Add a knowledge check or some practice.");
  return { content: tidyContent({ blocks, keys }), notes: [...new Set(notes)].slice(0, 60) };
}

/** A block as the AI would have written it, to show it what to rewrite. */
export function describeBlock(block: Block, key: BlockKey | undefined, pack: SourcePack): AiBlock | null {
  if (!canRewrite(block.type)) return null;
  const type: AiBlockType = block.type;
  const as = (fields: Partial<AiBlock>): AiBlock => ({ ...NO_FIELDS, type, title: block.title, ...fields });
  const form = (id: string) => pack.forms.find((f) => f.formId === id)?.ref ?? "";
  switch (block.type) {
    case "text":
      return as({ text: block.body });
    case "authority":
      return as({ ref: block.sourceId ? makeRef(block.kind, block.sourceId) : "", text: block.note });
    case "procedure":
      return as({ ref: pack.procedures.find((p) => p.id === block.procedureId)?.ref ?? "", text: block.note });
    case "worked_example":
      return as({ text: block.intro, report: block.text, points: block.notes.map((n) => ({ quote: n.quote, text: n.note, fix: "" })) });
    case "fix_it": {
      const k = key?.type === "fix_it" ? key : null;
      return as({ text: block.instructions, facts: block.facts, report: block.flawed, points: (k?.issues ?? []).map((i) => ({ quote: i.quote, text: i.problem, fix: i.fix })), answer: k?.corrected ?? "" });
    }
    case "practice": {
      const k = key?.type === "practice" ? key : null;
      return as({ text: block.instructions, facts: block.facts, points: (k?.criteria ?? []).map((c) => ({ quote: "", text: c.text, fix: "" })), answer: k?.modelAnswer ?? "" });
    }
    case "knowledge_check": {
      const k = key?.type === "knowledge_check" ? key : null;
      return as({
        questions: block.questions.map((q) => {
          const answer = k?.answers[q.id];
          const right = answer?.correct ?? [];
          const choices = q.kind === "order" ? right.flatMap((id) => q.choices.find((c) => c.id === id) ?? []) : q.choices;
          return {
            prompt: q.prompt,
            kind: q.kind,
            choices: choices.map((c) => c.text),
            correct: q.kind === "order" ? [] : choices.flatMap((c, i) => (right.includes(c.id) ? i + 1 : [])),
            explanation: answer?.explanation ?? "",
          };
        }),
      });
    }
    case "form_walkthrough":
      return as({ ref: form(block.formId), facts: block.facts, cells: block.steps.map((s) => ({ field: s.fieldKey, answers: s.value ? [s.value] : [], blank: !s.value, explanation: s.why })) });
    case "form_practice": {
      const k = key?.type === "form_practice" ? key : null;
      return as({
        ref: form(block.formId),
        text: block.instructions,
        facts: block.facts,
        cells: (k?.fields ?? []).map((f) => ({ field: f.fieldKey, answers: f.expected, blank: f.blank, explanation: f.explanation })),
      });
    }
  }
}
