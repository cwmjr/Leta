// What a lesson is made of. A lesson is an ordered list of blocks; anything that would give an answer
// away (correct choices, rubrics, model answers) is kept apart in `keys`, which trainees can't read.
// Pure, so it can be unit-tested and used in the browser.

import { z } from "zod";

const id = z.string().regex(/^[a-z0-9-]{4,40}$/);
const title = z.string().trim().max(160);
const markdown = z.string().max(20_000);
const short = z.string().max(2_000);

export const newBlockId = () => crypto.randomUUID().slice(0, 8);

// ---------------------------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------------------------
export const blockSchemas = {
  /** Teaching text in Markdown. Cites sources as [[law:3f2a9c1b]]. */
  text: z.object({ id, type: z.literal("text"), title, body: markdown }),
  /** A statute or case from the library, always shown as it is there now. */
  authority: z.object({ id, type: z.literal("authority"), title, kind: z.enum(["law", "case"]), sourceId: z.string().max(40), note: markdown }),
  /** A model report with notes pinned to its words. */
  worked_example: z.object({
    id,
    type: z.literal("worked_example"),
    title,
    intro: markdown,
    text: markdown,
    notes: z.array(z.object({ id, quote: short, note: short })).max(40),
  }),
  /** A report with problems for the trainee to find and fix. */
  fix_it: z.object({ id, type: z.literal("fix_it"), title, instructions: markdown, facts: markdown, flawed: markdown }),
  /** A short writing task with feedback. */
  practice: z.object({ id, type: z.literal("practice"), title, instructions: markdown, facts: markdown }),
  knowledge_check: z.object({
    id,
    type: z.literal("knowledge_check"),
    title,
    questions: z
      .array(
        z.object({
          id,
          prompt: short,
          kind: z.enum(["single", "multiple", "order"]),
          choices: z.array(z.object({ id, text: z.string().max(600) })).max(10),
        }),
      )
      .max(20),
  }),
  /** The agency's own form, filled in from example facts, with why each cell gets its answer. */
  form_walkthrough: z.object({
    id,
    type: z.literal("form_walkthrough"),
    title,
    formId: z.string().max(40),
    formVersionId: z.string().max(40),
    facts: markdown,
    steps: z.array(z.object({ id, fieldKey: z.string().max(63), value: short, why: short })).max(120),
  }),
  /** The trainee fills in the form from a fact pattern. */
  form_practice: z.object({
    id,
    type: z.literal("form_practice"),
    title,
    formId: z.string().max(40),
    formVersionId: z.string().max(40),
    instructions: markdown,
    facts: markdown,
  }),
  procedure: z.object({ id, type: z.literal("procedure"), title, procedureId: z.string().max(40), note: markdown }),
  clip: z.object({
    id,
    type: z.literal("clip"),
    title,
    youtubeId: z.string().regex(/^[A-Za-z0-9_-]{11}$/).or(z.literal("")),
    start: z.number().int().min(0).max(86_400).nullable(),
    end: z.number().int().min(0).max(86_400).nullable(),
    caption: markdown,
  }),
} as const;

export const blockSchema = z.discriminatedUnion("type", [
  blockSchemas.text,
  blockSchemas.authority,
  blockSchemas.worked_example,
  blockSchemas.fix_it,
  blockSchemas.practice,
  blockSchemas.knowledge_check,
  blockSchemas.form_walkthrough,
  blockSchemas.form_practice,
  blockSchemas.procedure,
  blockSchemas.clip,
]);
export type Block = z.infer<typeof blockSchema>;
export type BlockType = Block["type"];
export type BlockOf<T extends BlockType> = Extract<Block, { type: T }>;

// ---------------------------------------------------------------------------------------------
// Keys (staff only)
// ---------------------------------------------------------------------------------------------
const issue = z.object({ id, quote: short, problem: short, fix: short });
const criterion = z.object({ id, text: short });
const fieldKey = z.object({
  fieldKey: z.string().max(63),
  /** Accepted answers. For keyword fields, words that must all appear ("red|crimson" accepts either). */
  expected: z.array(z.string().max(4_000)).max(20),
  /** The field should be left empty. */
  blank: z.boolean(),
  /** Minutes for times, days for dates, units for numbers. */
  tolerance: z.number().min(0).max(100_000).nullable(),
  explanation: short,
  /** Scenarios only: the words of the facts this comes from. */
  quote: short.optional(),
});
export type FormFieldKey = z.infer<typeof fieldKey>;

export const keySchemas = {
  fix_it: z.object({ type: z.literal("fix_it"), issues: z.array(issue).max(40), corrected: markdown }),
  practice: z.object({ type: z.literal("practice"), criteria: z.array(criterion).max(20), modelAnswer: markdown }),
  knowledge_check: z.object({
    type: z.literal("knowledge_check"),
    /** By question id. `correct` is choice ids; for ordering questions, in the right order. */
    answers: z.record(z.string(), z.object({ correct: z.array(z.string().max(40)).max(10), explanation: short })),
  }),
  form_practice: z.object({ type: z.literal("form_practice"), fields: z.array(fieldKey).max(200) }),
} as const;

export const keySchema = z.discriminatedUnion("type", [keySchemas.fix_it, keySchemas.practice, keySchemas.knowledge_check, keySchemas.form_practice]);
export type BlockKey = z.infer<typeof keySchema>;
export type KeyOf<T extends BlockKey["type"]> = Extract<BlockKey, { type: T }>;
export type LessonKeys = Record<string, BlockKey>;

export const lessonContentSchema = z
  .object({ blocks: z.array(blockSchema).max(60, "A lesson can have at most 60 blocks."), keys: z.record(z.string(), keySchema) })
  .refine((c) => new Set(c.blocks.map((b) => b.id)).size === c.blocks.length, "Two blocks have the same id.");
export type LessonContent = { blocks: Block[]; keys: LessonKeys };

// ---------------------------------------------------------------------------------------------
// Working with content
// ---------------------------------------------------------------------------------------------
export const INTERACTIVE_TYPES = ["knowledge_check", "practice", "fix_it", "form_practice"] as const;
export type InteractiveType = (typeof INTERACTIVE_TYPES)[number];
export const isInteractive = (type: string): type is InteractiveType => (INTERACTIVE_TYPES as readonly string[]).includes(type);

/** Blocks a trainee has to do before the lesson counts as finished. */
export const requiredBlocks = (blocks: Block[]) => blocks.filter((b) => isInteractive(b.type));

export const BLOCK_LABELS: Record<BlockType, string> = {
  text: "Text",
  authority: "Statute or case",
  worked_example: "Worked example",
  fix_it: "Fix the report",
  practice: "Writing practice",
  knowledge_check: "Knowledge check",
  form_walkthrough: "Form walkthrough",
  form_practice: "Form practice",
  procedure: "Procedure",
  clip: "YouTube clip",
};

export const BLOCK_HINTS: Record<BlockType, string> = {
  text: "Explain something, with citations",
  authority: "Show a statute or case from your library",
  worked_example: "A model report with notes on why it works",
  fix_it: "A flawed report the trainee corrects",
  practice: "A short writing task with feedback",
  knowledge_check: "Questions scored right away",
  form_walkthrough: "Your form filled in, with why each answer goes there",
  form_practice: "The trainee fills in your form",
  procedure: "Steps and flowchart from your library",
  clip: "Part of a YouTube video",
};

export function emptyBlock(type: BlockType): { block: Block; key?: BlockKey } {
  const base = { id: newBlockId(), title: "" };
  switch (type) {
    case "text":
      return { block: { ...base, type, body: "" } };
    case "authority":
      return { block: { ...base, type, kind: "law", sourceId: "", note: "" } };
    case "worked_example":
      return { block: { ...base, type, intro: "", text: "", notes: [] } };
    case "fix_it":
      return { block: { ...base, type, instructions: "", facts: "", flawed: "" }, key: { type, issues: [], corrected: "" } };
    case "practice":
      return { block: { ...base, type, instructions: "", facts: "" }, key: { type, criteria: [], modelAnswer: "" } };
    case "knowledge_check": {
      return { block: { ...base, type, questions: [] }, key: { type, answers: {} } };
    }
    case "form_walkthrough":
      return { block: { ...base, type, formId: "", formVersionId: "", facts: "", steps: [] } };
    case "form_practice":
      return { block: { ...base, type, formId: "", formVersionId: "", instructions: "", facts: "" }, key: { type, fields: [] } };
    case "procedure":
      return { block: { ...base, type, procedureId: "", note: "" } };
    case "clip":
      return { block: { ...base, type, youtubeId: "", start: null, end: null, caption: "" } };
  }
}

/**
 * Cleans content before it's stored: drops keys without a block, gives every interactive block a key,
 * and puts an ordering question's choices in an order that doesn't give the answer away.
 */
export function tidyContent(content: LessonContent): LessonContent {
  const keys: LessonKeys = {};
  const blocks = content.blocks.map((block): Block => {
    if (!isInteractive(block.type)) return block;
    const key = content.keys[block.id];
    const own = key?.type === block.type ? key : emptyBlock(block.type).key!;
    keys[block.id] = own.type === "form_practice" ? { ...own, fields: own.fields.map((f) => ({ ...f, expected: f.expected.map((e) => e.trim()).filter(Boolean) })) } : own;
    if (block.type !== "knowledge_check") return block;
    return {
      ...block,
      // Choice ids are random, so sorting by them is a shuffle that stays the same on every save.
      questions: block.questions.map((q) => {
        if (q.kind !== "order") return q;
        const choices = [...q.choices].sort((a, b) => a.id.localeCompare(b.id));
        const right = own.type === "knowledge_check" ? (own.answers[q.id]?.correct ?? []) : [];
        return { ...q, choices: choices.every((c, i) => c.id === right[i]) ? choices.reverse() : choices };
      }),
    };
  });
  return { blocks, keys };
}

export type LessonProblem = { blockId: string; message: string };

const missing = (s: string) => s.trim() === "";

/** What still has to be filled in before a lesson can be published. */
export function lessonProblems({ blocks, keys }: LessonContent): LessonProblem[] {
  const out: LessonProblem[] = [];
  for (const block of blocks) {
    const say = (message: string) => out.push({ blockId: block.id, message });
    const key = keys[block.id];
    switch (block.type) {
      case "text":
        if (missing(block.body)) say("Write some text, or remove the block.");
        break;
      case "authority":
        if (!block.sourceId) say(`Choose the ${block.kind === "law" ? "statute" : "case"} to show.`);
        break;
      case "worked_example":
        if (missing(block.text)) say("Add the example text.");
        for (const n of block.notes) if (missing(n.quote) || !block.text.includes(n.quote)) say(`The note "${(n.note || "untitled").slice(0, 50)}" has to quote words from the example exactly.`);
        break;
      case "fix_it": {
        if (missing(block.flawed)) say("Add the report to fix.");
        const k = key?.type === "fix_it" ? key : null;
        if (!k?.issues.length) say("List at least one problem in the report.");
        if (!k || missing(k.corrected)) say("Add the corrected version.");
        break;
      }
      case "practice": {
        if (missing(block.instructions)) say("Say what the trainee should write.");
        const k = key?.type === "practice" ? key : null;
        if (!k?.criteria.some((c) => !missing(c.text))) say("Add at least one thing to look for.");
        if (!k || missing(k.modelAnswer)) say("Add a model answer.");
        break;
      }
      case "knowledge_check": {
        if (block.questions.length === 0) say("Add a question.");
        const k = key?.type === "knowledge_check" ? key : null;
        block.questions.forEach((q, i) => {
          const n = `Question ${i + 1}`;
          const ids = new Set(q.choices.map((c) => c.id));
          const correct = (k?.answers[q.id]?.correct ?? []).filter((c) => ids.has(c));
          if (missing(q.prompt)) say(`${n} needs its text.`);
          if (q.choices.filter((c) => !missing(c.text)).length < 2 || q.choices.some((c) => missing(c.text))) say(`${n} needs at least two choices, all filled in.`);
          else if (q.kind === "single" && correct.length !== 1) say(`${n}: mark the one right answer.`);
          else if (q.kind === "multiple" && correct.length === 0) say(`${n}: mark every right answer.`);
          else if (q.kind === "order" && correct.length !== q.choices.length) say(`${n}: put every step in order.`);
        });
        break;
      }
      case "form_walkthrough":
        if (!block.formVersionId) say("Choose a published form.");
        if (block.steps.length === 0) say("Add at least one step.");
        break;
      case "form_practice": {
        if (!block.formVersionId) say("Choose a published form.");
        if (missing(block.facts)) say("Add the facts the trainee fills the form in from.");
        const k = key?.type === "form_practice" ? key : null;
        if (!k?.fields.length) say("Give the answer for at least one field.");
        break;
      }
      case "procedure":
        if (!block.procedureId) say("Choose a procedure.");
        break;
      case "clip":
        if (!block.youtubeId) say("Add a YouTube link.");
        if (block.start != null && block.end != null && block.end <= block.start) say("The clip has to end after it starts.");
        break;
    }
  }
  return out;
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Rough time to work through a lesson, in minutes. */
export function estimateMinutes(blocks: Block[]): number {
  let minutes = 0;
  for (const b of blocks) {
    switch (b.type) {
      case "text":
        minutes += words(b.body) / 200;
        break;
      case "authority":
        minutes += 1.5;
        break;
      case "worked_example":
        minutes += words(b.text) / 150 + b.notes.length * 0.2;
        break;
      case "fix_it":
        minutes += 5 + words(b.flawed) / 150;
        break;
      case "practice":
        minutes += 6 + words(b.facts) / 200;
        break;
      case "knowledge_check":
        minutes += b.questions.length * 0.75;
        break;
      case "form_walkthrough":
        minutes += 1 + b.steps.length * 0.3;
        break;
      case "form_practice":
        minutes += 6;
        break;
      case "procedure":
        minutes += 2;
        break;
      case "clip":
        minutes += b.end != null ? Math.max(0, b.end - (b.start ?? 0)) / 60 : 3;
        break;
    }
  }
  return Math.max(1, Math.round(minutes));
}

/** The video id in any kind of YouTube link, or null. */
export function youtubeIdFrom(input: string): string | null {
  const text = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return text;
  const m = /^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/.exec(text);
  return m?.[1] ?? null;
}

/** Every piece of Markdown in a lesson that can cite sources. */
export function citableText(blocks: Block[]): string {
  return blocks
    .flatMap((b) => {
      switch (b.type) {
        case "text":
          return [b.body];
        case "authority":
        case "procedure":
          return [b.note];
        case "worked_example":
          return [b.intro];
        case "fix_it":
        case "practice":
          return [b.instructions];
        case "form_practice":
          return [b.instructions];
        case "clip":
          return [b.caption];
        default:
          return [];
      }
    })
    .join("\n\n");
}
