// Section numbers and case citations as people write them, reduced to keys that can be compared.
// Pure, so it can be unit-tested and used in the browser.

const normalizeDashes = (s: string) => s.normalize("NFKC").replace(/[‐-―−]/g, "-");

/** One part of a section number: digits, then up to two letters ("13A", "102", "57b"). */
const PART = String.raw`\d+[A-Za-z]{0,2}`;

/**
 * "§ 76-5-102(1)(a)" and "Sec. 76-5-102." both become "76-5-102", so a pasted list, a question and
 * the code itself all point at the same section.
 */
export function numberKey(text: string): string {
  return normalizeDashes(text)
    .trim()
    .replace(/^(?:§+|sections?\b|secs?\b\.?|articles?\b|arts?\b\.?)\s*/i, "")
    .replace(/\([\s\S]*$/, "")
    .replace(/\s+/g, "")
    .replace(/[.:;,-]+$/, "")
    .toLowerCase()
    .slice(0, 60);
}

/**
 * Keys of every section number mentioned in free text. Numbers with separators ("76-5-102",
 * "22.01", "5/12-3") always count; a bare number ("240") only after §, "section" or "PC".
 */
export function findSectionNumbers(text: string): string[] {
  const t = normalizeDashes(text);
  const out = new Set<string>();
  const withSeparators = new RegExp(String.raw`(?<![\w.$/-])${PART}(?:[-.:/]${PART})+(?![\w%])`, "g");
  for (const m of t.matchAll(withSeparators)) out.add(numberKey(m[0]));
  const bare = new RegExp(String.raw`(?:§+|\bsections?|\bsecs?\.?|\bp\.?c\.?|\bpenal code|\bv\.?c\.?)\s*(${PART})(?![\w-]|[.:/]\d)`, "gi");
  for (const m of t.matchAll(bare)) out.add(numberKey(m[1]));
  return [...out].filter(Boolean);
}

/** Regex source for section numbers shaped like the example: "76-5-102" also matches "76-5-102.5". */
export function numberPatternFrom(example: string): string | null {
  const key = normalizeDashes(example)
    .trim()
    .replace(/^(?:§+|sections?\b|secs?\b\.?|articles?\b|arts?\b\.?)\s*/i, "")
    .replace(/[.:;,\s]+$/, "");
  if (!new RegExp(`^${PART}(?:[-.:/]${PART})*$`).test(key)) return null;
  const separators = key.match(/[-.:/]/g) ?? [];
  const body = separators.reduce((re, sep) => `${re}${sep === "." ? "\\." : sep}${PART}`, PART);
  return String.raw`${body}(?:\.\d+[A-Za-z]{0,2})*`;
}

/** "-" for 76-5, "--" for 76-5-102, ":-" for 2C:12-1: numbers of the same code share a shape. */
export const numberShape = (number: string) => (normalizeDashes(number).match(/[-.:/]/g) ?? []).join("");

/** "Utah Code §" + "76-5-102" -> "Utah Code § 76-5-102". */
export function formatCitation(prefix: string, number: string): string {
  const p = prefix.trim();
  return (p ? `${p} ${number}` : number).slice(0, 160);
}

const REPORTER_CITATION = /(\d{1,4})\s+([A-Z][A-Za-z0-9.'\s]{0,30}?)\s+(\d{1,5})(?![\d-])/g;

/**
 * "392 U.S. 1, 30 (1968)" and "392 US 1" both become "392 us 1" (volume, reporter, first page).
 * Anything else becomes its letters and digits.
 */
export function caseCitationKey(citation: string): string {
  const text = citation.normalize("NFKC").trim();
  if (!text) return "";
  const m = [...text.matchAll(REPORTER_CITATION)][0];
  const key = m ? `${m[1]} ${m[2].toLowerCase().replace(/[^a-z0-9]/g, "")} ${m[3]}` : text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return key.slice(0, 160);
}

/** Keys of every reporter citation in free text ("does 490 U.S. 386 apply here?"). */
export function findCaseCitations(text: string): string[] {
  const keys = [...text.normalize("NFKC").matchAll(REPORTER_CITATION)].map((m) => `${m[1]} ${m[2].toLowerCase().replace(/[^a-z0-9]/g, "")} ${m[3]}`);
  return [...new Set(keys)];
}

/**
 * Splits a pasted list ("76-5-102, 76-5-103; § 76-6-206") into the keys to look up, plus any lines
 * that had no section number in them.
 */
export function parseCitationList(text: string): { keys: string[]; unreadable: string[] } {
  const keys = new Set<string>();
  const unreadable: string[] = [];
  for (const line of text.split(/[\n;]+/)) {
    const entry = line.trim();
    if (!entry) continue;
    const found = findSectionNumbers(entry);
    if (found.length) for (const k of found) keys.add(k);
    else {
      // A list of bare numbers ("240", "242") has no marker to go by, so take each item as one.
      const items = entry.split(",").map((s) => s.trim()).filter(Boolean);
      const bare = items.map(numberKey);
      if (bare.length && bare.every((k) => new RegExp(`^${PART}$`).test(k))) for (const k of bare) keys.add(k);
      else unreadable.push(entry.slice(0, 120));
    }
  }
  return { keys: [...keys], unreadable };
}
