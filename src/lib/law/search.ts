import "server-only";
import { embedQuery, type BudgetedAgency } from "@/lib/ai/embed";
import { findCaseCitations, findSectionNumbers } from "./citations";
import type { Db } from "./owner";
import type { CaseTreatment, LawElement, ReviewStatus } from "./types";

export type SectionHit = {
  id: string;
  source_id: string;
  source_title: string;
  citation: string;
  heading: string;
  path: string[];
  /** The start of the section, up to 6,000 characters. */
  excerpt: string;
  body_length: number;
  in_training: boolean;
  score: number;
};

export type CaseHit = {
  id: string;
  name: string;
  citation: string;
  court: string;
  decided_on: string | null;
  holding: string;
  rules: LawElement[];
  summary_status: ReviewStatus;
  treatment: CaseTreatment;
  treatment_note: string;
  passage_heading: string;
  passage: string;
  in_training: boolean;
  score: number;
};

export type LawSearchOptions = {
  /** Only what the agency trains on, or everything it can use: its own law, its state's and federal. */
  trainingOnly: boolean;
  sections: number;
  cases: number;
  feature: string;
};

/**
 * Searches statutes and cases by meaning and keywords. Section numbers and case citations in the
 * query are matched exactly and come first. Without AI it matches keywords only (`semantic` false).
 */
export async function searchLaw(
  supabase: Db,
  agency: BudgetedAgency,
  userId: string | null,
  query: string,
  opts: LawSearchOptions,
): Promise<{ sections: SectionHit[]; cases: CaseHit[]; semantic: boolean }> {
  const embedding = await embedQuery(agency, userId, opts.feature, query);
  const shared = {
    p_agency_id: agency.id,
    p_query: query,
    p_query_embedding: embedding ? JSON.stringify(embedding) : null,
    p_training_only: opts.trainingOnly,
  };
  const [sections, cases] = await Promise.all([
    opts.sections > 0
      ? supabase.rpc("match_law_sections", { ...shared, p_match_count: opts.sections, p_number_keys: findSectionNumbers(query) })
      : { data: [], error: null },
    opts.cases > 0
      ? supabase.rpc("match_case_law", { ...shared, p_match_count: opts.cases, p_citation_keys: findCaseCitations(query) })
      : { data: [], error: null },
  ]);
  if (sections.error) throw new Error(`Law search failed: ${sections.error.message}`);
  if (cases.error) throw new Error(`Case search failed: ${cases.error.message}`);
  return { sections: (sections.data ?? []) as SectionHit[], cases: (cases.data ?? []) as CaseHit[], semantic: embedding !== null };
}
