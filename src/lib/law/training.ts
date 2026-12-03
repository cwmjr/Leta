import "server-only";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { CaseLaw, LawSection, TrainingStatute } from "./types";

// Reads an agency's training set: the statutes and cases it teaches and tests.

export type TrainingStatuteRow = TrainingStatute & {
  section: Pick<LawSection, "id" | "agency_id" | "number" | "citation" | "heading" | "path" | "body_hash" | "removed_at"> & { source: { id: string; title: string } };
  categoryIds: string[];
  /** The statute's text changed after its elements were written. */
  textChanged: boolean;
};

export type TrainingCaseRow = {
  id: string;
  case_id: string;
  note: string;
  caseLaw: Pick<CaseLaw, "id" | "agency_id" | "name" | "citation" | "court" | "decided_on" | "holding" | "topics" | "summary_status" | "treatment" | "treatment_note">;
  categoryIds: string[];
};

const STATUTE_COLUMNS =
  "id, agency_id, law_section_id, note, elements, degrees, elements_status, elements_origin, elements_body_hash, elements_verified_at, section:law_sections!inner(id, agency_id, number, citation, heading, path, body_hash, removed_at, source:law_sources!inner(id, title))";

export const elementsTextChanged = (t: Pick<TrainingStatute, "elements_status" | "elements_body_hash">, bodyHash: string) =>
  t.elements_status !== "none" && t.elements_body_hash !== null && t.elements_body_hash !== bodyHash;

const byNumber = new Intl.Collator("en", { numeric: true });

export async function listTrainingStatutes(agencyId: string): Promise<TrainingStatuteRow[]> {
  const supabase = await createClient();
  const [rows, links] = await Promise.all([
    fetchAll<Record<string, unknown>>((from, to) =>
      supabase.from("agency_training_statutes").select(STATUTE_COLUMNS).eq("agency_id", agencyId).order("id").range(from, to),
    ),
    fetchAll<{ category_id: string; law_section_id: string }>((from, to) =>
      supabase.from("category_law_sections").select("category_id, law_section_id").eq("agency_id", agencyId).order("category_id").order("law_section_id").range(from, to),
    ),
  ]);
  return (rows as unknown as Omit<TrainingStatuteRow, "categoryIds" | "textChanged">[])
    .map((r) => ({
      ...r,
      categoryIds: links.filter((l) => l.law_section_id === r.law_section_id).map((l) => l.category_id),
      textChanged: elementsTextChanged(r, r.section.body_hash),
    }))
    .sort((a, b) => a.section.source.title.localeCompare(b.section.source.title) || byNumber.compare(a.section.number, b.section.number));
}

export async function listTrainingCases(agencyId: string): Promise<TrainingCaseRow[]> {
  const supabase = await createClient();
  const [{ data, error }, { data: links }] = await Promise.all([
    supabase
      .from("agency_training_cases")
      .select("id, case_id, note, caseLaw:case_law!inner(id, agency_id, name, citation, court, decided_on, holding, topics, summary_status, treatment, treatment_note)")
      .eq("agency_id", agencyId)
      .limit(1000),
    supabase.from("category_cases").select("category_id, case_id").eq("agency_id", agencyId).limit(1000),
  ]);
  if (error) throw new Error(`Couldn't load training cases: ${error.message}`);
  return ((data ?? []) as unknown as Omit<TrainingCaseRow, "categoryIds">[])
    .map((r) => ({ ...r, categoryIds: (links ?? []).filter((l) => l.case_id === r.case_id).map((l) => l.category_id as string) }))
    .sort((a, b) => a.caseLaw.name.localeCompare(b.caseLaw.name));
}

/** Just the ids, for marking what's already chosen while browsing the library. */
export async function trainingIds(agencyId: string): Promise<{ sectionIds: string[]; caseIds: string[] }> {
  const supabase = await createClient();
  const [sections, cases] = await Promise.all([
    fetchAll<{ law_section_id: string }>((from, to) =>
      supabase.from("agency_training_statutes").select("law_section_id").eq("agency_id", agencyId).order("id").range(from, to),
    ),
    fetchAll<{ case_id: string }>((from, to) =>
      supabase.from("agency_training_cases").select("case_id").eq("agency_id", agencyId).order("id").range(from, to),
    ),
  ]);
  return { sectionIds: sections.map((s) => s.law_section_id), caseIds: cases.map((c) => c.case_id) };
}

export async function getTrainingStatute(agencyId: string, sectionId: string): Promise<TrainingStatute | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("agency_training_statutes")
    .select("id, agency_id, law_section_id, note, elements, degrees, elements_status, elements_origin, elements_body_hash, elements_verified_at")
    .eq("agency_id", agencyId)
    .eq("law_section_id", sectionId)
    .maybeSingle();
  return data as TrainingStatute | null;
}
