// What goes in a lesson: the parts its maker ticked, and, if they chose, exactly which statutes, cases, policy, forms
// and report it uses. It's kept in words as the first lines of the lesson's plan, where staff can read and change it,
// so finishing or rewriting the lesson later keeps to it too. Pure, so it can be unit-tested and used in the browser.

import { z } from "zod";
import type { TaskType } from "@/lib/scenarios/content";
import { citedRefs } from "@/lib/tutor/refs";
import { citableText, type Block } from "./blocks";

export const PARTS = ["law", "cases", "policy", "scenario", "report", "forms"] as const;
export type Part = (typeof PARTS)[number];

export const PART_LABELS: Record<Part, string> = {
  law: "Law",
  cases: "Case law",
  policy: "Policy",
  scenario: "Scenario",
  report: "Report writing",
  forms: "Forms",
};

/** The parts that come out of the library, where particular ones can be chosen. */
export const SOURCE_PARTS = ["law", "cases", "policy", "forms"] as const;
export type SourcePart = (typeof SOURCE_PARTS)[number];

export type Recipe = {
  parts: Part[];
  /** The only ones to use, by name. A part that isn't here, or has none, is left to AI. */
  only: Partial<Record<SourcePart, string[]>>;
  /** The kind of report to write, by name. */
  report: string | null;
};

/** The plan's length in the database. */
const MAX_BRIEF = 6_000;
const MAX_NAME = 140;
/** How many of each can be chosen: what a lesson can teach well, and few enough that their names leave room for the plan. */
export const MAX_PICKS: Record<SourcePart, number> = { law: 6, cases: 4, policy: 6, forms: 2 };

const ids = (part: SourcePart) => z.array(z.uuid("Reload the page and try again.")).max(MAX_PICKS[part], `Choose up to ${MAX_PICKS[part]} under ${PART_LABELS[part].toLowerCase()}. A lesson can't teach more than that well.`);

/** What the builder sends: things from the library by id. The server looks up their names. */
export const recipeInput = z.object({
  parts: z
    .array(z.enum(PARTS))
    .min(1, "Tick what goes in it.")
    .refine((parts) => parts.some((p) => p !== "scenario"), "A scenario needs something to teach. Tick law, case law, policy, report writing or forms too."),
  picks: z.object({ law: ids("law"), cases: ids("cases"), policy: ids("policy"), forms: ids("forms") }),
  reportTypeId: z.uuid().nullable(),
});
export type RecipeInput = z.input<typeof recipeInput>;

// ---------------------------------------------------------------------------------------------
// In words, at the top of a plan
// ---------------------------------------------------------------------------------------------
const GOES_IN = "Goes in";
const LEAVE_OUT = "Leave out";
const REPORT = "Report to write";
/** What the request needed that the library didn't have, when it was planned. For staff; trainees never see it. */
const MISSING = "Gaps in your library";
const ONLY_LABELS: Record<SourcePart, string> = { law: "Statutes to use", cases: "Cases to use", policy: "Policy to use", forms: "Forms to use" };
const HEADINGS = [GOES_IN, LEAVE_OUT, ...Object.values(ONLY_LABELS), REPORT, MISSING];
const MAX_GAPS = 5;

/** A name as a plan lists it: on one line, and without the mark that separates names. */
export const planName = (name: string) => name.replace(/\s+/g, " ").replaceAll(";", ",").trim().slice(0, MAX_NAME).trim();

export const plainWords = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const inOrder = (parts: Part[]) => PARTS.filter((p) => parts.includes(p));
const labels = (parts: Part[]) => parts.map((p) => PART_LABELS[p]).join("; ");

function describe(recipe: Recipe): string {
  const parts = inOrder(recipe.parts);
  const out = PARTS.filter((p) => !parts.includes(p));
  return [
    `${GOES_IN}: ${labels(parts)}`,
    out.length > 0 && `${LEAVE_OUT}: ${labels(out)}`,
    ...SOURCE_PARTS.map((p) => parts.includes(p) && !!recipe.only[p]?.length && `${ONLY_LABELS[p]}: ${recipe.only[p].map(planName).join("; ")}`),
    parts.includes("report") && recipe.report && `${REPORT}: ${planName(recipe.report)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** The line of a plan that starts with this heading, or null. */
const lineOf = (brief: string, heading: string) => new RegExp(`^[ \\t]*${heading}:[ \\t]*(.*)$`, "im").exec(brief)?.[1].trim() ?? null;

/** What a plan says goes in, or null for a plan that doesn't say, where anything may be used. */
export function readRecipe(brief: string): Recipe | null {
  const named = (lineOf(brief, GOES_IN) ?? "").split(/[;,]/).map(plainWords);
  const parts = PARTS.filter((p) => named.includes(plainWords(PART_LABELS[p])));
  if (!parts.length) return null;
  const only: Recipe["only"] = {};
  for (const p of SOURCE_PARTS) {
    const names = (lineOf(brief, ONLY_LABELS[p]) ?? "").split(";").map((n) => n.trim()).filter(Boolean);
    if (parts.includes(p) && names.length) only[p] = names;
  }
  return { parts, only, report: (parts.includes("report") && lineOf(brief, REPORT)) || null };
}

/** The plan without the lines that say what goes in. */
export const withoutRecipe = (brief: string) =>
  brief
    .split("\n")
    .filter((line) => !HEADINGS.some((h) => line.trim().toLowerCase().startsWith(`${h.toLowerCase()}:`)))
    .join("\n")
    .trim();

/** What a plan says the library didn't have. */
export const readGaps = (brief: string) => (lineOf(brief, MISSING) ?? "").split("|").map((g) => g.trim()).filter(Boolean);

/** The plan, starting with what goes in, and what it needed that isn't in the library. */
export function withRecipe(recipe: Recipe, brief: string, gaps: string[] = []): string {
  const missing = gaps.slice(0, MAX_GAPS).map((g) => g.replace(/\s+/g, " ").replaceAll("|", "/").trim().slice(0, 300));
  const head = [describe(recipe), missing.length > 0 && `${MISSING}: ${missing.join(" | ")}`].filter(Boolean).join("\n");
  return `${head}\n\n${withoutRecipe(brief).slice(0, MAX_BRIEF - head.length - 2)}`.trim();
}

/** A plan to use in another agency, whose library has other statutes, policy and forms: the parts stay, the names go. */
export function withoutPicks(brief: string): string {
  const recipe = readRecipe(brief);
  return recipe ? withRecipe({ parts: recipe.parts, only: {}, report: null }, brief) : brief;
}

/** What several lessons have between them, for a test on all of them. */
export function mergeRecipes(recipes: (Recipe | null)[]): Recipe | null {
  const known = recipes.filter((r) => r !== null);
  // A lesson that doesn't say may use anything, so the test may too.
  if (!known.length || known.length < recipes.length) return null;
  const only: Recipe["only"] = {};
  for (const p of SOURCE_PARTS) {
    const having = known.filter((r) => r.parts.includes(p));
    if (having.length && having.every((r) => r.only[p]?.length)) only[p] = [...new Set(having.flatMap((r) => r.only[p]!))].slice(0, MAX_PICKS[p]);
  }
  return { parts: inOrder(known.flatMap((r) => r.parts)), only, report: known.find((r) => r.report)?.report ?? null };
}

// ---------------------------------------------------------------------------------------------
// Holding the library to it
// ---------------------------------------------------------------------------------------------
export const uses = (recipe: Recipe | null, part: Part) => !recipe || recipe.parts.includes(part);

/** The part goes in, and which ones is up to AI. */
export const leftToAi = (recipe: Recipe | null, part: SourcePart) => uses(recipe, part) && !recipe?.only[part]?.length;

/** The items of a part that may be used: the chosen ones, all of them when it's left to AI, or none when it's left out. */
export function allowed<T>(recipe: Recipe | null, part: SourcePart, items: T[], namesOf: (item: T) => string[]): T[] {
  if (!uses(recipe, part)) return [];
  if (leftToAi(recipe, part)) return items;
  const same = (name: string) => plainWords(planName(name));
  const wanted = new Set(recipe!.only[part]!.map(same));
  return items.filter((item) => namesOf(item).some((n) => wanted.has(same(n))));
}

/** The ticked parts that a written lesson has nothing on. A scenario can't be told from its blocks, so it isn't judged. */
export function missingParts(recipe: Recipe, blocks: Block[]): Part[] {
  const cited = citedRefs(citableText(blocks));
  const has = (...types: Block["type"][]) => blocks.some((b) => types.includes(b.type));
  const shows = (kind: "law" | "case") => blocks.some((b) => b.type === "authority" && b.kind === kind) || cited.some((r) => r.startsWith(`${kind}:`));
  const there: Record<Part, boolean> = {
    law: shows("law"),
    cases: shows("case"),
    policy: has("procedure") || cited.some((r) => r.startsWith("policy:")),
    scenario: true,
    report: has("practice", "fix_it"),
    forms: has("form_practice", "form_walkthrough"),
  };
  return recipe.parts.filter((p) => !there[p]);
}

/** The exercise that is a part, for the ones that are an exercise. Forms come first: the report comes last on a call. */
export const PART_EXERCISES = [
  { part: "forms", type: "form_practice" },
  { part: "report", type: "practice" },
] as const satisfies { part: Part; type: Block["type"] }[];

/** What a test on these parts asks of trainees, out of what the agency's library can test. Questions always fit. */
export const tasksFor = (parts: Part[], available: TaskType[]): TaskType[] => [
  ...(parts.includes("report") ? (["report"] as const) : []),
  ...available.filter(
    (t) =>
      t === "questions" ||
      (t === "legal" && (parts.includes("law") || parts.includes("cases"))) ||
      (t === "procedure" && parts.includes("policy")) ||
      (t === "forms" && parts.includes("forms")),
  ),
];

// ---------------------------------------------------------------------------------------------
// What the AI is told
// ---------------------------------------------------------------------------------------------
/** How many lessons to plan: one that brings everything together, or a few for a bigger subject. */
export const SIZES = ["one", "several"] as const;
export type LessonCount = (typeof SIZES)[number];

const names = (parts: Part[]) => parts.map((p) => PART_LABELS[p].toLowerCase()).join(", ");

/** For whoever plans the lessons. */
export function planningRules(recipe: Recipe, count: LessonCount): string {
  const parts = inOrder(recipe.parts);
  const out = PARTS.filter((p) => !parts.includes(p));
  return [
    `The training staff chose what goes in: ${names(parts)}.${out.length ? ` They left out ${names(out)}, so plan nothing on those, and don't list them as gaps.` : ""}`,
    "Cover everything the request asks for. If it asks a question, the lesson answers it.",
    "The lists above hold only what they chose. Where they list particular statutes, cases, policy or forms, use every one of them.",
    count === "one"
      ? `Plan exactly one lesson that brings ${parts.length > 1 ? "all of those parts" : "that"} together, instead of a lesson for each. Give the module the same title as its lesson, and the lesson all of these parts.`
      : "Plan 3 to 6 lessons. Put the parts that belong together in the same lesson, instead of giving each part a lesson of its own, and say under parts which ones each lesson has. Every part has to be in at least one lesson.",
    parts.includes("scenario") &&
      `The scenario is one call that runs through ${count === "one" ? "the lesson" : "each lesson that has it"}: say in the brief what the call is, what the officer has to decide in it, and how it ends. If the request describes the call, use that one.`,
    parts.includes("report") && `The trainee writes ${recipe.report ? `this report: ${recipe.report}` : "a report"}. Say in the brief what has to be documented for this kind of call.`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** For whoever plans a test on lessons with these parts. */
export function planningRulesForTest(recipe: Recipe): string {
  const out = PARTS.filter((p) => p !== "scenario" && !recipe.parts.includes(p));
  return `It tests lessons on ${names(recipe.parts.filter((p) => p !== "scenario"))}, and the lists above hold only what those lessons use.${out.length ? ` They left out ${names(out)}, so test nothing on those, and don't list them as gaps.` : ""} Use a new call, not the lessons' own.`;
}

const PART_RULES: Record<Part, string> = {
  law: "Law: show the statute the lesson turns on in an authority block, and have the trainee apply its elements to facts.",
  cases: "Case law: show the case in an authority block, and say in a sentence or two what it lets an officer do or stops them from doing here.",
  policy: "Policy: teach what the department allows, requires and forbids here, as a short list with each rule cited. When the request asks for reasons, such as when a vehicle may be towed, list every reason the policy gives. Use a procedure block when a listed procedure covers it.",
  scenario:
    "Scenario: the lesson is one call. Right after the opening, a text block titled for the call says what the officer is sent to, sees, hears and is told, in order, with times, up to the first decision. Every example and exercise after it carries the same call on. Ask what the officer should do at each decision, and why. Each exercise's facts repeat what it needs, with the same names, times and places.",
  report: "Report writing: a worked_example block on the part that officers most often get wrong, then a practice block where the trainee writes the report. The practice block's criteria are what has to be documented for this kind of call. A model report doesn't replace it: the trainee has to write.",
  forms: "Forms: a form_practice block on the form that this situation calls for.",
};

/** What one part looks like in a lesson, for writing just that. */
export const partRule = (part: Part) => PART_RULES[part];

/** For whoever writes the lesson. Null for a plan that doesn't say what goes in. */
export function writingRules(brief: string): string | null {
  const recipe = readRecipe(brief);
  if (!recipe) return null;
  const out = PARTS.filter((p) => !recipe.parts.includes(p));
  return [
    "The training staff chose what goes in this lesson. Every part gets its place:",
    ...recipe.parts.map((p) => `- ${PART_RULES[p]}`),
    out.length > 0 && `Teach nothing on what they left out (${names(out)}), and don't list it as a gap.${out.includes("forms") ? " When policy requires a form on this call, say so by name, but don't teach how to fill it in." : ""}`,
    recipe.parts.includes("scenario") && recipe.parts.includes("report") && "The report is on the lesson's own call. Its worked example is from a different one, so the trainee doesn't copy it.",
    "Bring the parts together in the order an officer needs them on the call, not one after another as separate subjects. Use as many blocks and exercises as the parts need, up to 9 blocks, and keep each one short: the whole lesson takes about 15 to 20 minutes. Leave out law and policy that this call doesn't turn on, even when it's in the sources.",
    `The lesson isn't finished until it has ${[
      (recipe.parts.includes("law") || recipe.parts.includes("cases")) && "an authority block",
      "a knowledge_check block",
      ...PART_EXERCISES.map(({ part, type }) => recipe.parts.includes(part) && `a ${type} block`),
    ]
      .filter(Boolean)
      .join(", ")}.${recipe.parts.includes("report") ? " Its last block is the practice block where the trainee writes the report." : ""}`,
    "The plan may list what's missing from the library. Staff already know about those, so don't list them again as gaps.",
  ]
    .filter(Boolean)
    .join("\n");
}
