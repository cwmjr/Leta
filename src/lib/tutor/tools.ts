import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { searchDocuments } from "@/lib/ingest/ingest";
import { loadOpinionText } from "@/lib/law/ingest-case";
import type { Db } from "@/lib/law/owner";
import { searchLaw, type CaseHit } from "@/lib/law/search";
import { caseCitation, type CaseTreatment, type LawDegree, type LawElement, type TrainingStatute } from "@/lib/law/types";
import type { Agency } from "@/lib/types";
import { makeRef, parseRef, type TutorSource, type TutorToolOutput } from "./refs";

const EXCERPT_CHARS = 3_500;
/** Longest text read_source returns (about 10,000 tokens). */
const FULL_CHARS = 40_000;

export type TutorContext = { supabase: Db; agency: Agency; userId: string };

const treatmentWarnings = (treatment: CaseTreatment, note: string): string[] => {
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

type TrainingInfo = {
  /** The agency's verified elements, ready to add to the statute's text. Empty when there are none. */
  elements: string;
  warnings: string[];
};

/**
 * What the agency has recorded about sections it trains on: verified elements, and whether the code
 * has moved on since. Elements written for an older text are left out, so the tutor relies on the
 * current text instead. Sections outside the training set aren't in the result.
 */
async function trainingInfo(ctx: TutorContext, sectionIds: string[]): Promise<Map<string, TrainingInfo>> {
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

const query = z.string().min(2).max(300);

/**
 * The tutor's tools. They run as the signed-in member, so row-level security limits them to what
 * that person can read, and they only look at this agency's law, cases and documents.
 */
export function createTutorTools(ctx: TutorContext) {
  const { supabase, agency, userId } = ctx;
  const trainingOnly = agency.settings.tutor_scope !== "whole_library";

  return {
    search_law: tool({
      description:
        "Searches the statutes, ordinances and court decisions this agency trains on. Use it before answering anything about the law. Search for one idea at a time, in the words a statute or court would use, or by section number or case citation.",
      inputSchema: z.object({ query: query.describe("What to look for, e.g. 'assault elements bodily injury' or '76-5-102'") }),
      execute: async ({ query }): Promise<TutorToolOutput> => {
        const found = await searchLaw(supabase, agency, userId, query, { trainingOnly, sections: 6, cases: 4, feature: "tutor_search" });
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
        const sources = [...sections, ...found.cases.map(caseSource)];
        return sources.length
          ? { sources }
          : { sources, note: trainingOnly ? "Nothing in the agency's training set matches. Try other words once; if that finds nothing, say the training set doesn't cover it." : "Nothing in the law library matches." };
      },
    }),

    search_policy: tool({
      description: "Searches this agency's own documents: policy manual, report-writing manual and procedures. Use it for anything about what the agency requires, its forms, or how to write reports.",
      inputSchema: z.object({ query: query.describe("What to look for, e.g. 'inventory before vehicle tow'") }),
      execute: async ({ query }): Promise<TutorToolOutput> => {
        const { hits } = await searchDocuments(supabase, agency, userId, query, { count: 5 });
        const sources = hits.map((h): TutorSource => {
          const pages = h.page_from == null ? "" : `, p. ${h.page_from}${h.page_to != null && h.page_to !== h.page_from ? `–${h.page_to}` : ""}`;
          return {
            ref: makeRef("policy", h.id),
            kind: "policy",
            id: h.id,
            label: `${h.document_title}${pages}`,
            title: h.heading,
            text: h.content.slice(0, EXCERPT_CHARS),
            partial: h.content.length > EXCERPT_CHARS,
            in_training: true,
            warnings: [],
          };
        });
        return sources.length ? { sources } : { sources, note: "Nothing in the agency's documents matches." };
      },
    }),

    read_source: tool({
      description: "Reads the full text of a statute or court opinion found earlier in this conversation. Use it when an excerpt is cut off or you need the exact wording.",
      inputSchema: z.object({ ref: z.string().describe("The source's ref, e.g. law:3f2a9c1b") }),
      execute: async ({ ref }): Promise<TutorToolOutput> => {
        const parsed = parseRef(ref);
        if (!parsed || parsed.kind === "policy") return { sources: [], note: "Only law and case refs from this conversation can be read in full." };
        const from = `${parsed.prefix}-0000-0000-0000-000000000000`;
        const to = `${parsed.prefix}-ffff-ffff-ffff-ffffffffffff`;

        if (parsed.kind === "law") {
          const { data } = await supabase
            .from("law_sections")
            .select("id, agency_id, citation, heading, body")
            .gte("id", from)
            .lte("id", to)
            .limit(2);
          const s = data?.length === 1 ? data[0] : null;
          if (!s || (s.agency_id !== null && s.agency_id !== agency.id)) return { sources: [], note: "That source wasn't found. Search for it again." };
          const info = (await trainingInfo(ctx, [s.id])).get(s.id);
          if (trainingOnly && !info) return { sources: [], note: "That section isn't in the agency's training set." };
          return {
            sources: [
              {
                ref: makeRef("law", s.id),
                kind: "law",
                id: s.id,
                label: s.citation,
                title: s.heading,
                text: s.body.slice(0, FULL_CHARS) + (info?.elements ?? ""),
                partial: s.body.length > FULL_CHARS,
                in_training: Boolean(info),
                warnings: info?.warnings ?? [],
              },
            ],
          };
        }

        const { data } = await supabase
          .from("case_law")
          .select("id, agency_id, name, citation, court, decided_on, treatment, treatment_note")
          .gte("id", from)
          .lte("id", to)
          .limit(2);
        const c = data?.length === 1 ? data[0] : null;
        if (!c || (c.agency_id !== null && c.agency_id !== agency.id)) return { sources: [], note: "That source wasn't found. Search for it again." };
        const { data: training } = await supabase.from("agency_training_cases").select("id").eq("agency_id", agency.id).eq("case_id", c.id).maybeSingle();
        if (trainingOnly && !training) return { sources: [], note: "That case isn't in the agency's training set." };
        const opinion = await loadOpinionText(supabase, c.id);
        return {
          sources: [
            {
              ref: makeRef("case", c.id),
              kind: "case",
              id: c.id,
              label: [c.name, caseCitation(c)].filter(Boolean).join(", "),
              title: c.court,
              text: opinion.slice(0, FULL_CHARS),
              partial: opinion.length > FULL_CHARS,
              in_training: Boolean(training),
              warnings: treatmentWarnings(c.treatment as CaseTreatment, c.treatment_note),
            },
          ],
        };
      },
    }),
  };
}
