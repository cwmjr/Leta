// What a code or ordinance book says about itself on its first pages: whose law it is and how it's cited. Pure.

import { z } from "zod";
import type { PageText } from "@/lib/ingest/chunk";
import { titleFromFileName } from "@/lib/library/document-details";
import type { AgencyPlace } from "./places";
import { JURISDICTIONS, type LawLevel } from "./types";

/** Pages that name a book: its cover, title page and the start of its contents. */
export const LAW_DETAIL_PAGES = 5;
const SAMPLE_CHARS = 12_000;
export const lawSample = (pages: PageText[]) => pages.map((p) => p.text).join("\n\n").slice(0, SAMPLE_CHARS);

export const lawDetailsSchema = z.object({
  title: z.string().describe("What this file is, such as 'Baton Rouge Code of Ordinances, Title 13 Criminal Law', or empty"),
  level: z.enum(["federal", "state", "county", "municipal", "unknown"]).describe("Whose law it is. A parish counts as county; a combined city and parish as municipal"),
  state: z.string().describe("Two-letter state code, or empty"),
  county: z.string().describe("County or parish name, or empty"),
  city: z.string().describe("City or town name, or empty"),
  citation: z.string().describe("What goes before a section number when it's cited, such as 'La. R.S.' or 'Baton Rouge Code §', or empty"),
  version: z.string().describe("Edition or supplement label as written, or empty"),
  current_through: z.object({
    date: z.string().describe("YYYY-MM-DD the text is current through, or empty"),
    written: z.string().describe("That date exactly as written, or empty"),
  }),
});

export type FoundLawDetails = {
  title: string;
  level: LawLevel;
  jurisdiction: string;
  county: string;
  city: string;
  citationPrefix: string;
  versionLabel: string;
  effectiveOn: string | null;
};

const plain = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const clip = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

/**
 * The details to save: what the file says where it really says it, and otherwise what's likeliest for whoever uploaded
 * it, which is local law of the agency's own city or county.
 */
export function lawDetails(found: z.infer<typeof lawDetailsSchema> | null, text: string, fileName: string, home: AgencyPlace | null): FoundLawDetails {
  const source = plain(`${fileName.replace(/[_-]+/g, " ")} ${text}`);
  const said = (s: string) => (plain(s) && source.includes(plain(s)) ? clip(s, 80) : "");
  const city = said(found?.city ?? "");
  const county = said(found?.county ?? "");
  const local: LawLevel = home && !home.city && home.county ? "county" : "municipal";
  const level: LawLevel = found && found.level !== "unknown" ? found.level : city ? "municipal" : county ? "county" : local;
  const state = found?.state.toUpperCase() ?? "";
  const isLocal = level === "county" || level === "municipal";
  const { date, written } = found?.current_through ?? { date: "", written: "" };
  const dated = z.iso.date().safeParse(date).success && said(written) !== "" && written.includes(date.slice(2, 4));
  return {
    title: clip(found?.title ?? "", 200) || titleFromFileName(fileName),
    level,
    jurisdiction: level === "federal" ? "US" : state in JURISDICTIONS && state !== "US" ? state : (home?.state ?? ""),
    county: isLocal ? county || (city ? "" : (home?.county ?? "")) : "",
    city: level === "municipal" ? city || (home?.city ?? "") : "",
    citationPrefix: clip(found?.citation ?? "", 60),
    versionLabel: said(found?.version ?? "").slice(0, 60),
    effectiveOn: dated ? date : null,
  };
}

/** Something about how a book was split that's worth a person's look, or null. */
export function splitWarning(sections: { heading: string; body: string }[], notFound: string[] = []): string | null {
  if (sections.length < 3) return "Very few sections were found. If the book has more, its numbers may not have been recognized.";
  const longest = Math.max(...sections.map((s) => s.body.length));
  if (longest > 60_000) return "One section is very long, so some that follow it may not have been recognized.";
  const bare = sections.filter((s) => !s.heading).length;
  if (bare > sections.length / 2) return "Most sections have no heading, so check that they start in the right place.";
  if (notFound.length) {
    const shown = notFound.slice(0, 8).join(", ");
    const more = notFound.length > 8 ? ` and ${notFound.length - 8} more` : "";
    return `${notFound.length === 1 ? "One section is" : `${notFound.length} sections are`} in the book's contents but couldn't be found in it: ${shown}${more}. Misprints and poor scans cause this, and the text may be at the end of the section before.`;
  }
  return null;
}
