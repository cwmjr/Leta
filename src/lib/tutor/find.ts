import "server-only";
import { searchDocuments } from "@/lib/ingest/ingest";
import type { Db } from "@/lib/law/owner";
import { searchLaw, type CaseHit } from "@/lib/law/search";
import { caseCitation, type CaseTreatment, type LawDegree, type LawElement, type TrainingStatute } from "@/lib/law/types";
import type { Agency } from "@/lib/types";
import { makeRef, type TutorSource } from "./refs";

// Finds passages in an agency's law, cases and documents that text can cite. Used by the tutor, and by
// people and AI writing lessons. Runs as the signed-in member, so row-level security applies.

const EXCERPT_CHARS = 3_500;

/** A null user is the server, checking content again after a source changed. */
export type SearchContext = { supabase: Db; agency: Agency; userId: string | null };

export const treatmentWarnings = (treatment: CaseTreatment, note: string): string[] => {
  const because = note ? `: ${note}` : "";
  if (treatment === "overruled") return [`Overruled${because}. It is not good law.`];
  if (treatment === "limited") return [`Limited by later decisions${because}.`];
  if (treatment === "unknown") return ["Nobody at this agency has checked whether this case is still good law."];
  return [];
};

/** Elements and degrees the agency verified, written out under the statute's text. */
function elementsText(elements: LawElement[], degrees: LawDegree[], note: string): string {
  const parts: string[] = [];
  if (elements.length) parts.push(`Elements, verified by the agency:\n${elements.map((e, i) => `${i + 1}. ${e.text}`).join("\n")}`);
  if (degrees.length) parts.push(`Degrees, verified by the agency:\n${degrees.map((d) => `- ${d.degree}${d.when ? `: ${d.when}` : ""}`).join("\n")}`);
  if (note) parts.push(`Note from the agency: ${note}`);
  return parts.length ? `\n\n${parts.join("\n\n")}` : "";
}

export type TrainingInfo = {
  /** The agency's verified elements, ready to add to the statute's text. Empty when there are none. */
  elements: string;
  warnings: string[];
};

/**
 * What the agency has recorded about sections it trains on: verified elements, and whether the code
 * has moved on since. Elements written for an older text are left out, so whoever uses them relies on
 * the current text instead. Sections outside the training set aren't in the result.
 */
export async function trainingInfo(ctx: SearchContext, sectionIds: string[]): Promise<Map<string, TrainingInfo>> {
  if (sectionIds.length === 0) return new Map();
  const { data } = await ctx.supabase
    .from("agency_training_statutes")
    .select("law_section_id, elements, degrees, note, elements_status, elements_body_hash, section:law_sections!inner(body_hash, removed_at)")
    .eq("agency_id", ctx.agency.id)
    .in("law_section_id", sectionIds);
  const rows = (data ?? []) as unknown as (Pick<TrainingStatute, "law_section_id" | "elements" | "degrees" | "note" | "elements_status" | "elements_body_hash"> & {
    section: { body_hash: string; removed_at: string | null };
  })[];
  return new Map(
    rows.map((r) => {
      const verified = r.elements_status === "verified";
      const stale = verified && r.elements_body_hash !== r.section.body_hash;
      const warnings: string[] = [];
      if (r.section.removed_at) warnings.push("The latest version of the code no longer has this section. It may have been repealed or renumbered.");
      if (stale) warnings.push("This statute changed after the agency verified its elements, so only its current text is given.");
      return [r.law_section_id, { elements: verified && !stale ? elementsText(r.elements, r.degrees, r.note) : "", warnings }];
    }),
  );
}

function caseSource(c: CaseHit): TutorSource {
  const brief =
    c.summary_status === "verified"
      ? `Holding: ${c.holding}\n${c.rules.map((r) => `- ${r.text}`).join("\n")}\n\nFrom the opinion:\n${c.passage}`
      : c.passage;
  return {
    ref: makeRef("case", c.id),
    kind: "case",
    id: c.id,
    label: [c.name, caseCitation(c)].filter(Boolean).join(", "),
    title: c.court,
    text: brief.slice(0, EXCERPT_CHARS),
    partial: true,
    in_training: c.in_training,
    warnings: treatmentWarnings(c.treatment, c.treatment_note),
  };
}

export async function findLaw(ctx: SearchContext, query: string, opts: { trainingOnly: boolean; sections: number; cases: number; feature: string }): Promise<TutorSource[]> {
  const found = await searchLaw(ctx.supabase, ctx.agency, ctx.userId, query, opts);
  const training = await trainingInfo(ctx, found.sections.map((s) => s.id));
  const sections = found.sections.map((s): TutorSource => {
    const info = training.get(s.id);
    return {
      ref: makeRef("law", s.id),
      kind: "law",
      id: s.id,
      label: s.citation,
      title: s.heading,
      text: s.excerpt.slice(0, EXCERPT_CHARS) + (info?.elements ?? ""),
      partial: s.body_length > EXCERPT_CHARS,
      in_training: s.in_training,
      warnings: info?.warnings ?? [],
    };
  });
  return [...sections, ...found.cases.map(caseSource)];
}

/** "Policy Manual, p. 12–13" */
export const passageLabel = (title: string, from: number | null, to: number | null) =>
  `${title}${from == null ? "" : `, p. ${from}${to != null && to !== from ? `–${to}` : ""}`}`;

type Passage = { id: string; document_title: string; heading: string; content: string; page_from: number | null; page_to: number | null };
const policySource = (h: Passage): TutorSource => ({
  ref: makeRef("policy", h.id),
  kind: "policy",
  id: h.id,
  label: passageLabel(h.document_title, h.page_from, h.page_to),
  title: h.heading,
  text: h.content.slice(0, EXCERPT_CHARS),
  partial: h.content.length > EXCERPT_CHARS,
  in_training: true,
  warnings: [],
});

export async function findPolicy(ctx: SearchContext, query: string, count: number, documentIds?: string[]): Promise<TutorSource[]> {
  const { hits } = await searchDocuments(ctx.supabase, ctx.agency, ctx.userId, query, { count, documentIds });
  return hits.map(policySource);
}

/** Every passage of one section of a document, in order, with the sections under it. */
export async function policySection(ctx: SearchContext, document: { id: string; title: string }, heading: string, count: number): Promise<TutorSource[]> {
  // Any character may stand for one that means something in a pattern, or that a plan writes differently.
  const pattern = heading.replace(/[%_\\,;*]/g, "_");
  const { data, error } = await ctx.supabase
    .from("standards_chunks")
    .select("id, heading, content, page_from, page_to")
    .eq("agency_id", ctx.agency.id)
    .eq("document_id", document.id)
    .ilike("heading", `%${pattern}%`)
    .order("ordinal")
    .limit(count);
  if (error) throw new Error(`Couldn't read that section: ${error.message}`);
  return ((data ?? []) as Omit<Passage, "document_title">[]).map((p) => policySource({ ...p, document_title: document.title }));
}
