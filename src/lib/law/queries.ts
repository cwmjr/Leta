import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import type { Agency } from "@/lib/types";
import { reaches, type AgencyPlace } from "./places";
import type { CaseLaw, LawSection, LawSource, SectionListing } from "./types";

// Reads for the legal library's pages. Row-level security decides what comes back; these filters
// keep each page to the library it's about.

const SOURCE_COLUMNS =
  "id, agency_id, title, level, jurisdiction, county, city, citation_prefix, section_example, version_label, effective_on, storage_path, file_name, mime_type, size_bytes, ingest_status, ingest_error, revision, section_count, char_count, ingested_at, archived_at";
const CASE_COLUMNS =
  "id, agency_id, name, citation, other_citations, court, jurisdiction, decided_on, topics, summary, holding, rules, summary_status, summary_verified_at, treatment, treatment_note, treatment_checked_on, origin, source_url, storage_path, file_name, ingest_status, ingest_error, chunk_count, char_count, archived_at";

const isUuid = (s: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);

/** Law an agency can use: its own, its state's shared law, and federal law. */
const reachable = (agency: Pick<Agency, "id" | "state">) =>
  `agency_id.eq.${agency.id},and(agency_id.is.null,jurisdiction.in.(US${agency.state ? `,${agency.state}` : ""}))`;

/** Sources in the shared library (null), or everything an agency can use. */
export async function listLawSources(agency: (Pick<Agency, "id"> & AgencyPlace) | null): Promise<LawSource[]> {
  const supabase = await createClient();
  const query = supabase.from("law_sources").select(SOURCE_COLUMNS).order("jurisdiction").order("title");
  const { data, error } = await (agency ? query.or(reachable(agency)) : query.is("agency_id", null));
  if (error) throw new Error(`Couldn't load law sources: ${error.message}`);
  // The query knows the state; which city's or county's shared law reaches this agency is decided here.
  return ((data ?? []) as LawSource[]).filter((s) => !agency || s.agency_id === agency.id || reaches(s, agency));
}

export async function getLawSource(id: string): Promise<LawSource> {
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("law_sources").select(SOURCE_COLUMNS).eq("id", id).maybeSingle();
  if (!data) notFound();
  return data as LawSource;
}

export async function listSections(sourceId: string): Promise<SectionListing[]> {
  const supabase = await createClient();
  return fetchAll<SectionListing>((from, to) =>
    supabase
      .from("law_sections")
      .select("id, number, citation, heading, path, removed_at")
      .eq("source_id", sourceId)
      .order("ordinal")
      .order("id")
      .range(from, to),
  );
}

export const getSection = cache(async (id: string): Promise<LawSection & { source: Pick<LawSource, "id" | "title" | "jurisdiction" | "version_label" | "effective_on"> }> => {
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const { data } = await supabase
    .from("law_sections")
    .select("id, source_id, agency_id, number, citation, heading, path, body, body_hash, removed_at, source:law_sources!inner(id, title, jurisdiction, version_label, effective_on)")
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();
  return data as unknown as Awaited<ReturnType<typeof getSection>>;
});

/** Cases in the shared library (null), or everything an agency can use. */
export async function listCases(agency: Pick<Agency, "id" | "state"> | null): Promise<CaseLaw[]> {
  const supabase = await createClient();
  const query = supabase.from("case_law").select(CASE_COLUMNS).order("name").limit(1000);
  const { data, error } = await (agency ? query.or(reachable(agency)) : query.is("agency_id", null));
  if (error) throw new Error(`Couldn't load cases: ${error.message}`);
  return (data ?? []) as CaseLaw[];
}

export const getCase = cache(async (id: string): Promise<CaseLaw> => {
  if (!isUuid(id)) notFound();
  const supabase = await createClient();
  const { data } = await supabase.from("case_law").select(CASE_COLUMNS).eq("id", id).maybeSingle();
  if (!data) notFound();
  return data as CaseLaw;
});
