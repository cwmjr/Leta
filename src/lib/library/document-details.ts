import { z } from "zod";
import type { PageText } from "@/lib/ingest/chunk";
import type { StandardsDocument } from "./types";

export const MAX_TITLE = 200;
export const MAX_VERSION = 60;

/** A readable title from a file name: no extension, underscores, or the long number many systems add on export. */
export function titleFromFileName(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "");
  const clean = base
    .replace(/[\s_-]+\d{8,}$/, "")
    .replace(/_+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (clean || base.trim() || "Untitled document").slice(0, MAX_TITLE);
}

/** Whether the title is still the one the file gave it, so a better one can take its place. */
export const isFileTitle = (title: string, fileName: string) => title === titleFromFileName(fileName) || title === fileName.replace(/\.[^.]+$/, "");

const PAGE_CHARS = 6000;

/**
 * The parts of a document that say what it is: its first two pages and its last, headers and footers included, since
 * that's where the dates usually are. A file without pages gives its start and its end.
 */
export function detailsSample(pages: PageText[]): string {
  if (pages.length === 1) {
    const { text } = pages[0];
    return text.length <= PAGE_CHARS * 2 ? text : `${text.slice(0, PAGE_CHARS)}\n…\n${text.slice(-PAGE_CHARS)}`;
  }
  const picked = pages.length <= 3 ? pages : [pages[0], pages[1], pages[pages.length - 1]];
  return picked.map((p) => p.text.slice(0, PAGE_CHARS)).join("\n\n--- page ---\n\n");
}

const foundDate = z.object({
  date: z.string().describe("YYYY-MM-DD, or empty when the document doesn't say"),
  written: z.string().describe("The date exactly as it's written in the document, or empty"),
});

export const detailsSchema = z.object({
  title: z.string().describe("The document's title with its number, or empty"),
  version: z.string().describe("The version or revision label as written, or empty"),
  effective: foundDate.describe("When it takes or took effect"),
  revised: foundDate.describe("When it was last revised, amended or updated"),
});

export type DocumentDetails = { title: string | null; versionLabel: string; effectiveOn: string | null; revisedOn: string | null };

const plain = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Keeps only what the document really says: a date or version that isn't in its text was made up. */
export function checkDetails(found: z.infer<typeof detailsSchema>, text: string): DocumentDetails {
  const source = plain(text);
  const inText = (s: string) => plain(s) !== "" && source.includes(plain(s));
  const date = ({ date, written }: z.infer<typeof foundDate>) => {
    if (!z.iso.date().safeParse(date).success || !inText(written)) return null;
    // "6/12/25" and "June 12, 2025" both hold the year's last two digits.
    return written.includes(date.slice(2, 4)) ? date : null;
  };
  const version = found.version.trim();
  return {
    title: found.title.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE) || null,
    versionLabel: version.length <= MAX_VERSION && inText(version) ? version : "",
    effectiveOn: date(found.effective),
    revisedOn: date(found.revised),
  };
}

const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { dateStyle: "medium" });

/** "Rev. 3 · Effective Jun 12, 2025 · Revised Jan 4, 2026", or empty when nothing is known. */
export function describeDetails(d: Pick<StandardsDocument, "version_label" | "effective_on" | "revised_on">): string {
  return [d.version_label, d.effective_on && `Effective ${day(d.effective_on)}`, d.revised_on && `Revised ${day(d.revised_on)}`].filter(Boolean).join(" · ");
}
