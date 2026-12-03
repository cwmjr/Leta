// What the AI returns when it reads a statute or an opinion, and how that becomes a draft for an
// admin to verify. Pure, so it can be unit-tested and its estimates used in the browser. Every
// quote is checked against the text it's said to come from.

import { z } from "zod";
import { quoteFinder } from "@/lib/ai/grounding";
import { MODELS, estimateCostUsd, roughTokens } from "@/lib/ai/models";
import type { LawDegree, LawElement } from "./types";

/** Statutes quote single words ("knowingly"), so even short quotes count. */
const MIN_QUOTE_CHARS = 4;

/** Longest section the AI reads in one go (about 20,000 tokens); longer ones are usually definitions lists. */
export const MAX_ELEMENTS_CHARS = 80_000;
/** About 150,000 tokens: longer than almost any opinion. */
export const MAX_OPINION_CHARS = 600_000;
/** Most statutes drafted in one run, so a run finishes within the server's time limit. */
export const MAX_ELEMENTS_BATCH = 25;

/** Estimated cost of drafting elements for sections with these lengths in characters. */
export function estimateElementsCost(bodyChars: number[]): number {
  return bodyChars.reduce((sum, n) => sum + estimateCostUsd(MODELS.legalAnalysis, { inputTokens: roughTokens(n) + 1_200, outputTokens: 1_200 }), 0);
}

export const estimateCaseBriefCost = (opinionChars: number) =>
  estimateCostUsd(MODELS.legalAnalysis, { inputTokens: roughTokens(opinionChars) + 1_200, outputTokens: 2_500 });

const quote = z.string().describe("Words copied exactly from the text that this comes from, as short as possible");

export const elementsOutputSchema = z.object({
  elements: z
    .array(z.object({ text: z.string().describe("One thing that must be shown, in plain words"), quote }))
    .describe("For an offense, each element the officer must establish. For a section that grants authority or sets a duty, each condition. Empty for pure definitions."),
  degrees: z
    .array(
      z.object({
        degree: z.string().describe("The classification exactly as the section names it, e.g. Class A misdemeanor"),
        when: z.string().describe("What makes it this degree, in plain words"),
        quote,
      }),
    )
    .describe("Each degree or classification this section sets. Empty if it sets none."),
});

export const caseBriefOutputSchema = z.object({
  summary: z.string().describe("What happened and how the court ruled, in three to six plain sentences"),
  holding: z.string().describe("The rule the decision stands for, in one or two sentences"),
  rules: z
    .array(z.object({ text: z.string().describe("One thing an officer must do, or be able to show, under this decision"), quote }))
    .describe("The test the court sets, broken into its parts"),
  topics: z.array(z.string()).describe("Two to six short topics, e.g. Investigative stops, Frisk, Reasonable suspicion"),
});

const newId = () => crypto.randomUUID().slice(0, 8);
const clip = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Returns a check for quotes from this statute or opinion. An empty quote never passes. */
export const lawQuoteFinder = (source: string) => quoteFinder(source, MIN_QUOTE_CHARS);

export function toElements(items: { text: string; quote: string }[], source: string, max = 60): LawElement[] {
  const found = lawQuoteFinder(source);
  return items
    .map((e) => ({ text: clip(e.text, 600), quote: clip(e.quote, 600) }))
    .filter((e) => e.text)
    .slice(0, max)
    .map((e) => ({ id: newId(), ...e, quote_verified: found(e.quote) }));
}

export function toDegrees(items: { degree: string; when: string; quote: string }[], source: string): LawDegree[] {
  const found = lawQuoteFinder(source);
  return items
    .map((d) => ({ degree: capitalize(clip(d.degree, 160)), when: clip(d.when, 600), quote: clip(d.quote, 600) }))
    .filter((d) => d.degree)
    .slice(0, 40)
    .map((d) => ({ id: newId(), ...d, quote_verified: found(d.quote) }));
}

// What the editors send back. Quotes are checked again on the server, so "found in the text" can't
// be claimed from the browser.
const editedQuote = z.string().trim().max(600);
export const editedElementsSchema = z
  .array(z.object({ text: z.string().trim().min(1, "Every element needs some text.").max(600), quote: editedQuote }))
  .max(60);
export const editedDegreesSchema = z
  .array(z.object({ degree: z.string().trim().min(1, "Every degree needs a name.").max(160), when: z.string().trim().max(600), quote: editedQuote }))
  .max(40);

export function cleanTopics(topics: string[]): string[] {
  const seen = new Map<string, string>();
  for (const t of topics.map((x) => clip(x, 60))) if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
  return [...seen.values()].slice(0, 12);
}
