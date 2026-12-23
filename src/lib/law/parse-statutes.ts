// Splits the text of a code or ordinance file into its numbered sections, with the title, chapter
// and part each one sits in. Pure, so it can be unit-tested.
//
// Codes are published in many layouts ("76-5-102. Assault -- Penalties.", "Sec. 22.01. ASSAULT.",
// "§ 18.2-57.2", "240. An assault is ..."), so the reader works out what this file's section
// numbers look like, from an example the admin gives or from the most common shape in the file.
// Then it takes lines that start with such a number and read like a heading, not a cross-reference
// that happened to wrap onto a new line.

import { cleanLines, type PageText } from "@/lib/ingest/chunk";
import { numberKey, numberPatternFrom, numberShape } from "./citations";
import { reflow, wordsOf } from "./reflow";

export type ParsedSection = {
  ordinal: number;
  /** As printed, e.g. "76-5-102.5". */
  number: string;
  numberKey: string;
  heading: string;
  /** e.g. ["Title 76 Utah Criminal Code", "Chapter 5 Offenses Against the Individual"]. */
  path: string[];
  body: string;
};

export type ParsedCode = {
  sections: ParsedSection[];
  /** Numbers listed without any text: contents pages and repealed sections. */
  empty: number;
  /** Numbers the contents list that weren't found with any text, unless they're marked reserved or repealed. */
  notFound: string[];
};

export class StatuteParseError extends Error {
  readonly name = "StatuteParseError";
}

export const MAX_SECTION_CHARS = 200_000;
const MAX_HEADING_WORDS = 16;

const MARKER = String.raw`(?:§+\s*|(?:sec(?:tion|\.)?|art(?:icle|\.)?)\s+)`;
/** Any plausible section number: two or more parts, or one part after a marker. */
const ANY_NUMBER = String.raw`\d+[A-Za-z]{0,2}(?:[-.:/]\d+[A-Za-z]{0,2})+`;

/** A number on its own after a marker, with or without a decimal: Louisiana prints "§14." and "§30.1." side by side. */
const MARKED_LINE = new RegExp(String.raw`^${MARKER}(\d+[A-Za-z]{0,2}(?:\.\d+[A-Za-z]{0,2})*)(?![\w-]|[:/]\d)(.*)$`, "i");

/** What a code puts in front of its section numbers. Whichever it uses for its headings, the other is a reference. */
const MARKERS = { word: String.raw`(?:Sec\.|SEC\.|Section|SECTION)\s+`, sign: String.raw`§+\s*` } as const;
/** A marker counts as the code's own when this many headings, and this share of them, have it. */
const MARKER_LINES = 20;
const MARKER_SHARE = 0.3;

/** "Sec. 9: 1065." is 9:1065 with a stray space. */
const LOOSE_NUMBER = /^((?:Sec\.|§)\s*\d+[:-])\s+(?=\d)()/;

/** Tables and indexes after the last section. They're full of section numbers, and none of it is law. */
const BACK_MATTER = /^(?:(?:code|charter|general|subject)\s+)?index$|^(?:[a-z]+\s+){0,3}(?:comparative|reference|disposition|conversion|derivation|cross[- ]reference)\s+tables?$/i;

const PAGE_EDGE = [
  // "1304.2Supp. No. 79", "Supp. No. 142   CD13:45"
  /^\S{0,12}\s*supp(?:lement|\.)?\s*no\.?\s*\d+(?:\s+\S{1,12})?$/i,
  // "§ 9:61 LICENSING AND REGULATION": a heading has a full stop after its number, or isn't all capitals.
  /^§+\s*[\dA-Za-z:.-]*\d[A-Za-z]?\s*[A-Z][A-Z\d\s.,;&'’()/-]*$/,
  /^[A-Z][A-Z\s,;&'’()/-]*§+\s*[\dA-Za-z:.-]*\d[A-Za-z]?$/,
  /^\[?the next page is \S+\]?$/i,
];

/**
 * Takes out running headers and footers that change from page to page. They're looked for on the whole page, since a
 * scanned page in two columns has them in the middle of its text.
 */
function trimPages(pages: PageText[]): PageText[] {
  if (pages.length < 3) return pages;
  return pages.map((p) => ({ ...p, text: p.text.split("\n").filter((l) => !PAGE_EDGE.some((re) => re.test(l.trim()))).join("\n") }));
}

/** Whether this code ends its headings with a full stop, so one that hasn't had its stop yet goes on to the next line. */
function headingsEndWithStop(lines: string[], pattern: RegExp): boolean {
  let stopped = 0;
  let open = 0;
  let previous = "";
  for (const line of lines) {
    const hit = line ? readSectionLine(line, pattern, previous) : null;
    if (hit?.rest) {
      if (/\.(?:\s|$)/.test(hit.rest)) stopped++;
      else open++;
    }
    previous = line;
  }
  return stopped >= MARKER_LINES && stopped > open;
}

const LEVELS = ["title", "subtitle", "division", "chapter", "subchapter", "article", "part", "subpart"] as const;
const HIERARCHY = new RegExp(String.raw`^(${LEVELS.join("|")})\s+([0-9]+[0-9A-Za-z.-]*|[IVXLC]+[A-Z]?|[A-Z])(?=$|[\s.:—–-])[\s.:—–-]*(.*)$`, "i");

/** Words that end a line only when the sentence goes on, so the next line isn't a heading. */
const CONTINUES = /(?:\b(?:section|sections|sec\.|under|in|of|or|and|to|by|with|from|through|the|subsection|chapter|title|see|than|as)|[,§(])$/i;

const squeeze = (s: string) => s.replace(/\s+/g, " ").trim();
const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Drops the dots and page number at the end of a contents-page line. */
const stripLeader = (s: string) => s.replace(/\s*(?:\.\s?){3,}\s*\d*\s*$/, "").trim();

type Heading = { number: string; rest: string };

/** Reads a line as "number + heading", or null when it's prose that starts with a number. */
function readSectionLine(line: string, pattern: RegExp, previous: string): Heading | null {
  const m = pattern.exec(line);
  if (!m) return null;
  const [, number, after] = m;
  // "76-5-102(1)(a)" and "76-5-102, 76-5-103" are references.
  if (/^\s*[(,;)]/.test(after) && !/^\s+\(/.test(after)) return null;
  const rest = after.replace(/^[\s.:—–-]+/, "").trim();
  // A full stop right after the number is a heading's, even one printed without a capital.
  if (/^[a-z]/.test(rest) && !/^\.\s+[a-z]+ [a-z]+/.test(after)) return null;
  if (previous && CONTINUES.test(previous)) return null;
  return { number: number.replace(/[.:]+$/, ""), rest: stripLeader(rest) };
}

/**
 * Splits the text after a section number into its heading and the start of its body. Headings end
 * at the first full stop ("ASSAULT. (a) A person commits…"). A long first sentence is body text:
 * some codes print no headings.
 */
export function splitHeading(rest: string): { heading: string; body: string; open: boolean } {
  const text = squeeze(rest);
  if (!text) return { heading: "", body: "", open: true };
  const m = /^(.+?[^\s.])\.(?:\s+(.*))?$/.exec(text.replace(/\b(No|Nos|Inc|Dept|U\.S|St)\. /g, "$1․ "));
  const first = (m ? m[1] : text).replace(/․/g, ".");
  const remainder = (m?.[2] ?? "").replace(/․/g, ".");
  if (wordCount(first) > MAX_HEADING_WORDS) return { heading: "", body: text, open: false };
  // "An assault is an unlawful attempt." is a sentence, not a heading.
  if (m && /\b(?:is|are|means|shall|may|must|commits)\b/i.test(first) && first !== first.toUpperCase()) return { heading: "", body: text, open: false };
  return { heading: first, body: remainder, open: !m };
}

/** The marker the headings with this kind of number have, when they mostly have one. */
function headingMarker(lines: string[], number: string): string | null {
  const count = { word: 0, sign: 0, none: 0 };
  const kinds = { word: new RegExp(`^${MARKERS.word}(${number})(.*)$`), sign: new RegExp(`^${MARKERS.sign}(${number})(.*)$`), none: new RegExp(`^(${number})(.*)$`) };
  let previous = "";
  for (const line of lines) {
    for (const kind of ["word", "sign", "none"] as const) if (line && readSectionLine(line, kinds[kind], previous)) count[kind]++;
    previous = line;
  }
  const total = count.word + count.sign + count.none;
  const best = count.word >= count.sign ? "word" : "sign";
  return count[best] >= MARKER_LINES && count[best] >= total * MARKER_SHARE ? MARKERS[best] : null;
}

/** The shape most section-like lines in the file share, with an example of it. */
function detectPattern(lines: string[]): string | null {
  const probe = new RegExp(`^(?:${MARKER})?(${ANY_NUMBER})(.*)$`, "i");
  const shapes = new Map<string, { count: number; example: string }>();
  let marked = 0;
  let whole = 0;
  let previous = "";
  for (const line of lines) {
    if (line) {
      const hit = readSectionLine(line, probe, previous);
      if (hit) {
        // "76-5-102.5" counts as the same shape as "76-5-102".
        const number = /-/.test(hit.number) ? hit.number.replace(/\.\d+[A-Za-z]{0,2}$/, "") : hit.number;
        const s = shapes.get(numberShape(number)) ?? { count: 0, example: number };
        s.count++;
        shapes.set(numberShape(number), s);
      }
      const single = readSectionLine(line, MARKED_LINE, previous);
      if (single) {
        marked++;
        if (!single.number.includes(".")) whole++;
      }
    }
    previous = line;
  }
  const best = [...shapes.values()].sort((a, b) => b.count - a.count)[0];
  // A code that numbers its sections 1, 2, 2.1, 3 … after a § or "Section". Going by the decimal ones alone would lose
  // every whole number.
  if (whole > 0 && marked > (best?.count ?? 0)) return "MARKED";
  return best ? numberPatternFrom(best.example) : null;
}

type Draft = { number: string; heading: string; headingOpen: boolean; path: string[]; lines: string[] };

export function parseStatutes(pages: PageText[], opts: { sectionExample?: string } = {}): ParsedCode {
  // Keep digits when looking for running headers: a section number alone on its line isn't one. Page numbers are the
  // exception: "Page 12 of 90", and "Supp. No. 142 CD13:45" at the foot of ordinance books.
  const trimmed = trimPages(pages);
  const words = wordsOf(trimmed.map((p) => p.text).join("\n"));
  const lines = cleanLines(trimmed, (line) => line.toLowerCase().replace(/\bpage \d+(?: of \d+)?\b/g, "page #").replace(/\bcd ?\d+(?:[:.]\d+)*\b/g, "cd#")).map((l) => l.text.replace(LOOSE_NUMBER, "$1$2"));

  const example = opts.sectionExample?.trim();
  let source: string | null;
  if (example) {
    source = numberPatternFrom(example);
    if (!source) throw new StatuteParseError(`"${example}" doesn't look like a section number. Enter one exactly as the file prints it, such as 76-5-102.`);
  } else {
    source = detectPattern(lines);
  }
  if (!source) {
    throw new StatuteParseError("Elassan couldn't find numbered sections in this file. Enter an example section number exactly as the file prints it, such as 76-5-102.");
  }
  const marker = source === "MARKED" ? null : headingMarker(lines, source);
  const pattern =
    source === "MARKED"
      ? MARKED_LINE
      : marker
        ? new RegExp(`^${marker}(${source})(?![\\w]|[-.:/]\\w)(.*)$`)
        : new RegExp(`^(?:${MARKER})?(${source})(?![\\w]|[-.:/]\\w)(.*)$`, "i");

  const stops = headingsEndWithStop(lines, pattern);
  const drafts: Draft[] = [];
  const path: (string | undefined)[] = [];
  let current: Draft | null = null;
  let previous = "";
  /** Index in `path` still waiting for its name ("CHAPTER 5" with the name on the next line). */
  let unnamed: number | null = null;

  for (const line of lines) {
    if (!line) {
      if (current) {
        current.headingOpen = current.headingOpen && !current.heading;
        current.lines.push("");
      }
      previous = "";
      continue;
    }

    // What comes after belongs to no section, until one starts again: some books have more than one part.
    if (BACK_MATTER.test(line)) {
      current = null;
      unnamed = null;
      previous = "";
      continue;
    }

    const section = readSectionLine(line, pattern, previous);
    if (section) {
      unnamed = null;
      const { heading, body, open } = splitHeading(section.rest);
      current = { number: section.number, heading, headingOpen: open, path: path.filter((p): p is string => !!p), lines: body ? [body] : [] };
      drafts.push(current);
      previous = line;
      continue;
    }

    const level = HIERARCHY.exec(line);
    // "title 38 (i) This part shall…" is a sentence that wrapped, not a heading.
    if (level && !/^[a-z]/.test(line) && !/^\(/.test(level[3]) && !(previous && CONTINUES.test(previous)) && !/^[a-z]/.test(level[3]) && wordCount(level[3]) <= MAX_HEADING_WORDS && !/[;,]$/.test(line)) {
      const rank = LEVELS.indexOf(level[1].toLowerCase() as (typeof LEVELS)[number]);
      const name = stripLeader(level[3]).replace(/\.$/, "");
      const label = `${level[1][0].toUpperCase()}${level[1].slice(1).toLowerCase()} ${level[2].replace(/[.:]+$/, "")}`;
      path.length = rank;
      path[rank] = squeeze(`${label} ${name}`).replace(/\*+$/, "").slice(0, 200);
      unnamed = name ? null : rank;
      current = null;
      previous = line;
      continue;
    }
    if (unnamed !== null) {
      if (wordCount(line) <= MAX_HEADING_WORDS && !/[.;,]$/.test(line)) path[unnamed] = squeeze(`${path[unnamed]} ${stripLeader(line)}`).replace(/\*+$/, "").slice(0, 200);
      // "PARKS AND" goes on to the next line.
      if (/\b(?:and|of|or|the|for|to|in)$|[,&]$/i.test(line)) continue;
      unnamed = null;
      previous = line;
      continue;
    }

    // The footnote under a contents list isn't the text of the last section listed.
    if (current && !current.lines.some(Boolean) && /^\*\s?(?:cross|editor|state law|charter|note)/i.test(line)) {
      current = null;
      previous = line;
      continue;
    }

    if (current) {
      // A heading can sit on the line after its number, or run over onto a second line.
      const startsBody = /^(?:\(|\d+[.)]|[a-z][.)]\s)/.test(line);
      if (current.headingOpen && !startsBody && current.lines.length === 0 && wordCount(`${current.heading} ${line}`) <= MAX_HEADING_WORDS + 8) {
        if (!current.heading) {
          const { heading, body, open } = splitHeading(line);
          current.heading = heading;
          current.headingOpen = open;
          if (body) current.lines.push(body);
          previous = line;
          continue;
        }
        if (stops || /(?:--?|—|;|,|\b(?:and|or|of|by|to|for|with|in|the|a))$/i.test(current.heading)) {
          const { heading, body, open } = splitHeading(line);
          if (heading) {
            current.heading = squeeze(reflow(`${current.heading}\n${heading}`, words).join(" "));
            current.headingOpen = stops && open;
            if (body) current.lines.push(body);
            previous = line;
            continue;
          }
        }
      }
      current.headingOpen = false;
      current.lines.push(line);
    }
    previous = line;
  }

  // The same number can appear twice: on a contents page (no text) and where it's printed in full.
  // Keep the longest.
  const best = new Map<string, { draft: Draft; body: string; order: number }>();
  let empty = 0;
  const listed = new Map<string, string>();
  drafts.forEach((draft, order) => {
    const body = reflow(draft.lines.join("\n"), words).join("\n");
    const key = numberKey(draft.number);
    if (!body) {
      empty++;
      if (!/\b(?:reserved|repealed|deleted|expired)\b/i.test(draft.heading)) listed.set(key, draft.number);
      return;
    }
    if (body.length > MAX_SECTION_CHARS) {
      throw new StatuteParseError(
        `Section ${draft.number} came out over ${MAX_SECTION_CHARS.toLocaleString("en-US")} characters long, so the sections after it weren't recognized. Enter an example section number exactly as the file prints it.`,
      );
    }
    const existing = best.get(key);
    if (!existing || body.length > existing.body.length) best.set(key, { draft, body, order });
  });
  const sections = [...best.entries()]
    .sort(([, a], [, b]) => a.order - b.order)
    .map(([key, { draft, body }], ordinal) => ({
      ordinal,
      number: draft.number.slice(0, 60),
      numberKey: key,
      heading: squeeze(draft.heading).slice(0, 500),
      path: draft.path.slice(0, 8),
      body,
    }));

  if (sections.length === 0) {
    throw new StatuteParseError(
      example
        ? `Elassan found no sections numbered like "${example}" with text under them. Check the example against the file.`
        : "Elassan found section numbers but no text under them. This may be only a table of contents.",
    );
  }
  return { sections, empty, notFound: [...listed].filter(([key]) => !best.has(key)).map(([, number]) => number) };
}
