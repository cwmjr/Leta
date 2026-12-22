// Row types for the legal library (migration 20261204000100_legal_library.sql).

import type { IngestStatus } from "@/lib/library/types";

export type LawLevel = "federal" | "state" | "county" | "municipal";
export type CaseTreatment = "good_law" | "limited" | "overruled" | "unknown";
export type ReviewStatus = "none" | "draft" | "verified";
export type ElementsOrigin = "ai" | "manual" | "shared";

export const LAW_LEVEL_LABELS: Record<LawLevel, string> = {
  federal: "Federal",
  state: "State",
  county: "County or parish",
  municipal: "City or town",
};

export const TREATMENT_LABELS: Record<CaseTreatment, string> = {
  good_law: "Good law",
  limited: "Limited",
  overruled: "Overruled",
  unknown: "Not checked",
};

export type LawSource = {
  id: string;
  agency_id: string | null;
  title: string;
  level: LawLevel;
  jurisdiction: string;
  county: string;
  city: string;
  citation_prefix: string;
  section_example: string;
  version_label: string;
  effective_on: string | null;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  ingest_status: IngestStatus;
  ingest_error: string | null;
  revision: number;
  section_count: number;
  char_count: number;
  ingested_at: string | null;
  archived_at: string | null;
};

/** A section as listed in an outline: everything but its text. */
export type SectionListing = {
  id: string;
  number: string;
  citation: string;
  heading: string;
  path: string[];
  removed_at: string | null;
};

export type LawSection = SectionListing & {
  source_id: string;
  agency_id: string | null;
  body: string;
  body_hash: string;
};

/** One thing an officer must be able to show, with the words of the law it comes from. */
export type LawElement = { id: string; text: string; quote: string; quote_verified: boolean };
/** A level or degree of the offense, and when it applies. */
export type LawDegree = { id: string; degree: string; when: string; quote: string; quote_verified: boolean };

export type CaseLaw = {
  id: string;
  agency_id: string | null;
  name: string;
  citation: string;
  other_citations: string[];
  court: string;
  jurisdiction: string;
  decided_on: string | null;
  topics: string[];
  summary: string;
  holding: string;
  rules: LawElement[];
  summary_status: ReviewStatus;
  summary_verified_at: string | null;
  treatment: CaseTreatment;
  treatment_note: string;
  treatment_checked_on: string | null;
  origin: "upload" | "courtlistener";
  source_url: string | null;
  storage_path: string | null;
  file_name: string | null;
  ingest_status: IngestStatus;
  ingest_error: string | null;
  chunk_count: number;
  char_count: number;
  archived_at: string | null;
};

export type TrainingStatute = {
  id: string;
  agency_id: string;
  law_section_id: string;
  note: string;
  elements: LawElement[];
  degrees: LawDegree[];
  elements_status: ReviewStatus;
  elements_origin: ElementsOrigin | null;
  elements_body_hash: string | null;
  elements_verified_at: string | null;
};

/** US states, DC and territories, plus US for federal law. */
export const JURISDICTIONS: Record<string, string> = {
  US: "United States (federal)",
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
  DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  AS: "American Samoa", GU: "Guam", MP: "Northern Mariana Islands", PR: "Puerto Rico", VI: "U.S. Virgin Islands",
};

export const jurisdictionName = (code: string) => (code === "US" ? "Federal" : (JURISDICTIONS[code] ?? code));

/** "392 U.S. 1 (1968)" */
export function caseCitation(c: Pick<CaseLaw, "citation" | "decided_on">): string {
  const year = c.decided_on?.slice(0, 4);
  if (!c.citation) return year ?? "";
  return year ? `${c.citation} (${year})` : c.citation;
}
