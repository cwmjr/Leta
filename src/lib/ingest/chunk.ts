// Splits a document's text into sections for search and for the AI to cite. Pure, so it can be
// unit-tested. Sections follow the document's own headings ("4.12 Vehicle Storage",
// "PROCEDURE") and stay a few hundred tokens long. They never overlap, so joining them in order
// gives back the whole (cleaned) document.

import { roughTokens } from "@/lib/ai/models";

/** The text of one page (page is null for formats without pages, like Word files). */
export type PageText = { page: number | null; text: string };

export type DocumentChunk = {
  ordinal: number;
  /** Heading path, e.g. "Chapter 4 Vehicles › 4.12 Vehicle Storage". */
  heading: string;
  content: string;
  pageFrom: number | null;
  pageTo: number | null;
  tokenCount: number;
};

type Line = { text: string; page: number | null };

export const TARGET_TOKENS = 450;
export const MAX_TOKENS = 800;
const MAX_HEADING_WORDS = 12;

const PAGE_NUMBER = /^(page\s*)?\d+(\s*(of|\/)\s*\d+)?$/i;
const NUMBERED_HEADING =
  /^(?:(section|sec\.?|policy|chapter|article|part|procedure|rule|appendix)\s+)?(\d+(?:\.\d+)*|[A-Z])[.):]?\s+(\S.*)$/i;
const KEYWORD_ONLY_HEADING = /^(section|policy|chapter|article|part|procedure|appendix)\s+(\d+(?:\.\d+)*|[A-Z]|[IVXLC]+)\.?$/i;

function normalizeLine(line: string): string {
  // Some PDFs contain NUL characters, which the database can't store.
  return line.replace(/\u0000/g, "").replace(/ /g, " ").replace(/[ \t]+/g, " ").trim();
}

/** A line's shape with its digits blanked, to spot running headers like "Page 3 of 40". */
const shape = (line: string) => line.toLowerCase().replace(/\d+/g, "#");

/**
 * Lines of the whole document, without page numbers and without running headers and footers
 * (lines that repeat on most pages). `shapeOf` decides when two lines count as the same.
 */
export function cleanLines(pages: PageText[], shapeOf: (line: string) => string = shape): Line[] {
  const perPage = pages.map((p) => ({
    page: p.page,
    lines: p.text.replace(/\r\n?/g, "\n").split("\n").map(normalizeLine),
  }));

  const boilerplate = new Set<string>();
  if (perPage.length >= 3) {
    const counts = new Map<string, number>();
    for (const p of perPage) {
      for (const s of new Set(p.lines.filter(Boolean).map(shapeOf))) counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    const threshold = Math.max(3, Math.ceil(perPage.length * 0.6));
    for (const [s, n] of counts) if (n >= threshold) boilerplate.add(s);
  }

  const out: Line[] = [];
  for (const p of perPage) {
    for (const text of p.lines) {
      if (!text) {
        // Keep one blank line as a paragraph break.
        if (out.length && out[out.length - 1].text !== "") out.push({ text: "", page: p.page });
        continue;
      }
      if (PAGE_NUMBER.test(text) || boilerplate.has(shapeOf(text))) continue;
      out.push({ text, page: p.page });
    }
  }
  while (out.length && out[out.length - 1].text === "") out.pop();
  return out;
}

/** Heading depth (1 = top level) if the line looks like a heading, otherwise null. */
export function headingLevel(line: string): number | null {
  const text = line.trim();
  if (text.length < 2 || text.length > 120) return null;
  if (/[.,;]$/.test(text)) return null;

  if (KEYWORD_ONLY_HEADING.test(text)) return 1;

  const numbered = NUMBERED_HEADING.exec(text);
  if (numbered) {
    const [, keyword, number, rest] = numbered;
    const words = rest.split(/\s+/).length;
    const titleLike = /^[A-Z(]/.test(rest) && words <= MAX_HEADING_WORDS;
    if (!titleLike) return null;
    const depth = /^\d/.test(number) ? number.split(".").length : 1;
    // "1 Notify dispatch" (a single number, no keyword) is more likely a list item than a
    // heading, unless it's written in capitals.
    if (!keyword && depth === 1 && !/^[A-Z][A-Z\s&,'()/-]+$/.test(rest)) return null;
    return Math.min(depth, 6);
  }

  const letters = text.replace(/[^A-Za-z]/g, "");
  const isCaps = letters.length >= 3 && letters === letters.toUpperCase();
  if (isCaps && text.split(/\s+/).length <= MAX_HEADING_WORDS) return 1;
  return null;
}

/** Splits an over-long paragraph at sentence ends so no piece is longer than MAX_TOKENS. */
function splitLongLine(line: Line): Line[] {
  if (roughTokens(line.text) <= MAX_TOKENS) return [line];
  const sentences = line.text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [line.text];
  const out: Line[] = [];
  let buffer = "";
  for (const s of sentences) {
    if (buffer && roughTokens(buffer + s) > TARGET_TOKENS) {
      out.push({ text: buffer.trim(), page: line.page });
      buffer = "";
    }
    // A single "sentence" longer than the limit (no punctuation) is cut by length.
    if (roughTokens(s) > MAX_TOKENS) {
      for (let i = 0; i < s.length; i += TARGET_TOKENS * 4) out.push({ text: s.slice(i, i + TARGET_TOKENS * 4).trim(), page: line.page });
      continue;
    }
    buffer += s;
  }
  if (buffer.trim()) out.push({ text: buffer.trim(), page: line.page });
  return out;
}

export function chunkDocument(pages: PageText[]): DocumentChunk[] {
  const chunks: DocumentChunk[] = [];
  const stack: string[] = [];
  let heading = "";
  let lines: Line[] = [];
  let tokens = 0;
  let hasBody = false;

  const flush = () => {
    const content = lines
      .map((l) => l.text)
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (content) {
      // Page range from lines with text; a paragraph break carried over from the next page doesn't count.
      const numbered = lines.filter((l) => l.text).map((l) => l.page).filter((p): p is number => p != null);
      chunks.push({
        ordinal: chunks.length,
        heading,
        content,
        pageFrom: numbered.length ? Math.min(...numbered) : null,
        pageTo: numbered.length ? Math.max(...numbered) : null,
        tokenCount: roughTokens(content),
      });
    }
    lines = [];
    tokens = 0;
    hasBody = false;
  };

  for (const raw of cleanLines(pages)) {
    const level = raw.text ? headingLevel(raw.text) : null;
    if (level) {
      // A run of headings ("CHAPTER 4" then "4.12 Vehicle Storage") stays in one section.
      if (hasBody) flush();
      stack.length = level - 1;
      stack[level - 1] = raw.text;
      heading = stack.filter(Boolean).join(" › ").slice(0, 500);
      lines.push(raw);
      tokens += roughTokens(raw.text);
      continue;
    }
    for (const line of splitLongLine(raw)) {
      const t = roughTokens(line.text);
      // Past the target size, break at the next paragraph or sentence end; never pass the maximum.
      const previous = lines.at(-1)?.text ?? "";
      const atBreak = line.text === "" || previous === "" || /[.!?:]["')\]]?$/.test(previous);
      if (hasBody && tokens + t > TARGET_TOKENS && (atBreak || tokens + t > MAX_TOKENS)) flush();
      if (line.text === "" && lines.length === 0) continue;
      lines.push(line);
      tokens += t;
      if (line.text) hasBody = true;
    }
  }
  flush();
  return chunks;
}

/** The document's text rebuilt from its chunks, as the AI reads it. */
export function joinChunks(chunks: Pick<DocumentChunk, "content">[]): string {
  return chunks.map((c) => c.content).join("\n\n");
}
