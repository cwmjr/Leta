import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { loadOpinionText } from "@/lib/law/ingest-case";
import { caseCitation, type CaseTreatment } from "@/lib/law/types";
import { findLaw, findPolicy, trainingInfo, treatmentWarnings, type SearchContext } from "./find";
import { makeRef, parseRef, refRange, type TutorToolOutput } from "./refs";

/** Longest text read_source returns (about 10,000 tokens). */
const FULL_CHARS = 40_000;

const query = z.string().min(2).max(300);

/**
 * The tutor's tools. They run as the signed-in member, so row-level security limits them to what
 * that person can read, and they only look at this agency's law, cases and documents.
 */
export function createTutorTools(ctx: SearchContext) {
  const { supabase, agency } = ctx;
  const trainingOnly = agency.settings.tutor_scope !== "whole_library";

  return {
    search_law: tool({
      description:
        "Searches the statutes, ordinances and court decisions this agency trains on. Use it before answering anything about the law. Search for one idea at a time, in the words a statute or court would use, or by section number or case citation.",
      inputSchema: z.object({ query: query.describe("What to look for, e.g. 'assault elements bodily injury' or '76-5-102'") }),
      execute: async ({ query }): Promise<TutorToolOutput> => {
        const sources = await findLaw(ctx, query, { trainingOnly, sections: 6, cases: 4, feature: "tutor_search" });
        return sources.length
          ? { sources }
          : { sources, note: trainingOnly ? "Nothing in the agency's training set matches. Try other words once; if that finds nothing, say the training set doesn't cover it." : "Nothing in the law library matches." };
      },
    }),

    search_policy: tool({
      description: "Searches this agency's own documents: policy manual, report-writing manual and procedures. Use it for anything about what the agency requires, its forms, or how to write reports.",
      inputSchema: z.object({ query: query.describe("What to look for, e.g. 'inventory before vehicle tow'") }),
      execute: async ({ query }): Promise<TutorToolOutput> => {
        const sources = await findPolicy(ctx, query, 5);
        return sources.length ? { sources } : { sources, note: "Nothing in the agency's documents matches." };
      },
    }),

    read_source: tool({
      description: "Reads the full text of a statute or court opinion found earlier in this conversation. Use it when an excerpt is cut off or you need the exact wording.",
      inputSchema: z.object({ ref: z.string().describe("The source's ref, e.g. law:3f2a9c1b") }),
      execute: async ({ ref }): Promise<TutorToolOutput> => {
        const parsed = parseRef(ref);
        if (!parsed || parsed.kind === "policy") return { sources: [], note: "Only law and case refs from this conversation can be read in full." };
        const [from, to] = refRange(parsed.prefix);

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
