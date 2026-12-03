// Grades one cell of a filled-in form against its answer key. Pure, so it can be unit-tested. Used for
// form practice in lessons now, and for graded scenarios later.

import type { FormField } from "@/lib/library/types";
import type { FormFieldKey } from "@/lib/learn/blocks";

export type FieldValue = string | boolean | undefined;

export type FieldGrade = {
  fieldKey: string;
  /** "review": needs AI or a person (free text), "skipped": not graded. */
  status: "correct" | "partial" | "incorrect" | "review" | "skipped";
  score: number;
  max: number;
};

type GradableField = Pick<FormField, "key" | "field_type" | "options" | "grading_method" | "points">;

const BLANK_WORDS = new Set(["", "na", "none", "notapplicable", "nil", "blank"]);

/** Lowercase letters and digits only, so case, spacing and punctuation don't matter. Keeps decimal points. */
export function normalizeText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .replace(/(\d)\.(?=\d)/g, "$1\u0001")
    .replace(/[^\p{L}\p{N}\u0001]+/gu, "")
    .replace(/\u0001/g, ".");
}

/** Empty, "N/A", "none", "-" and the like all count as leaving a field blank. */
export const isBlank = (value: FieldValue) => value === undefined || value === false || (typeof value === "string" && BLANK_WORDS.has(normalizeText(value)));

export function parseNumber(value: string): number | null {
  const m = /-?\d[\d,]*(?:\.\d+)?|-?\.\d+/.exec(value.normalize("NFKC"));
  if (!m) return null;
  const n = Number(m[0].replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Days since 1970 for a real calendar date, or null. */
function dayNumber(year: number, month: number, day: number): number | null {
  const full = year < 100 ? (year > 68 ? 1900 : 2000) + year : year;
  const d = new Date(Date.UTC(full, month - 1, day));
  if (d.getUTCFullYear() !== full || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return Math.round(d.getTime() / 86_400_000);
}

/** Reads a date in the ways people write them: 2026-03-14, 3/14/26, March 14, 2026, 14 Mar 2026. */
export function parseDate(value: string): number | null {
  const t = value.normalize("NFKC").toLowerCase();
  let m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) return dayNumber(+m[1], +m[2], +m[3]);
  m = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/.exec(t);
  if (m) return dayNumber(+m[3], +m[1], +m[2]);
  m = /\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4}|\d{2})\b/.exec(t);
  if (m && MONTHS.includes(m[1].slice(0, 3))) return dayNumber(+m[3], MONTHS.indexOf(m[1].slice(0, 3)) + 1, +m[2]);
  m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{4}|\d{2})\b/.exec(t);
  if (m && MONTHS.includes(m[2].slice(0, 3))) return dayNumber(+m[3], MONTHS.indexOf(m[2].slice(0, 3)) + 1, +m[1]);
  return null;
}

/** Minutes after midnight: 14:05, 1405, 1405 hrs, 2:05 pm. */
export function parseTime(value: string): number | null {
  // Take any date out first, so its digits aren't read as a time.
  const t = value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\d{4}-\d{1,2}-\d{1,2}t?/, " ")
    .replace(/\b\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2})\b/, " ")
    .replace(/\b[a-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}\b/, " ")
    .replace(/\b\d{1,2}\s+[a-z]{3,9}\.?,?\s+\d{4}\b/, " ");
  const m = /\b(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?\.?(?:m\b)?/.exec(t) ?? /\b(\d{1,2})()\s*([ap])\.?m\b/.exec(t) ?? /\b(\d{2})(\d{2})()\b/.exec(t) ?? /\b(\d)(\d{2})()\s*(?:h|hrs|hours)?\b/.exec(t);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2] || 0);
  if (m[3]) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (m[3] === "p" ? 12 : 0);
  }
  return hour <= 24 && minute < 60 ? (hour % 24) * 60 + minute : null;
}

function matchesDateTime(type: GradableField["field_type"], value: string, expected: string, tolerance: number): boolean {
  const days = [parseDate(value), parseDate(expected)] as const;
  const times = [parseTime(value), parseTime(expected)] as const;
  if (type === "time" || (type !== "date" && days[1] === null)) {
    if (times[0] === null || times[1] === null) return false;
    const gap = Math.abs(times[0] - times[1]);
    return Math.min(gap, 1440 - gap) <= tolerance;
  }
  if (days[0] === null || days[1] === null) return false;
  if (type === "date" || times[1] === null) return Math.abs(days[0] - days[1]) <= (type === "date" ? tolerance : 0);
  if (times[0] === null) return false;
  return Math.abs(days[0] * 1440 + times[0] - (days[1] * 1440 + times[1])) <= tolerance;
}

const isTicked = (s: string) => ["true", "yes", "checked", "x", "1"].includes(normalizeText(s));

export function gradeField(field: GradableField, key: FormFieldKey, value: FieldValue): FieldGrade {
  const max = field.points;
  const result = (status: FieldGrade["status"], score = 0): FieldGrade => ({ fieldKey: field.key, status, score: Math.round(score * 100) / 100, max: status === "skipped" ? 0 : max });
  const right = () => result("correct", max);
  const wrong = () => result("incorrect");

  if (field.grading_method === "not_graded") return result("skipped");

  if (field.field_type === "checkbox") {
    const shouldTick = !key.blank && key.expected.some(isTicked);
    return (value === true) === shouldTick ? right() : wrong();
  }
  if (key.blank) return isBlank(value) ? right() : wrong();
  if (isBlank(value)) return wrong();

  const text = String(value);
  if (field.field_type === "radio" || field.field_type === "select") {
    const option = field.options.find((o) => o.value === text);
    const given = [text, option?.label ?? ""].map(normalizeText).filter(Boolean);
    return key.expected.some((e) => given.includes(normalizeText(e))) ? right() : wrong();
  }

  switch (field.grading_method) {
    case "exact":
    case "one_of":
      // Dates and times typed in another format still count.
      if (field.field_type === "date" || field.field_type === "time" || field.field_type === "datetime") {
        return key.expected.some((e) => matchesDateTime(field.field_type, text, e, 0)) ? right() : wrong();
      }
      return key.expected.some((e) => normalizeText(e) === normalizeText(text)) ? right() : wrong();
    case "numeric_tolerance": {
      const given = parseNumber(text);
      return given !== null &&
        key.expected.some((e) => {
          const n = parseNumber(e);
          return n !== null && Math.abs(n - given) <= (key.tolerance ?? 0) + 1e-9;
        })
        ? right()
        : wrong();
    }
    case "date_time_tolerance":
      return key.expected.some((e) => matchesDateTime(field.field_type, text, e, key.tolerance ?? 0)) ? right() : wrong();
    case "keywords": {
      const haystack = ` ${text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
      const needed = key.expected.filter((e) => e.trim());
      const found = needed.filter((e) =>
        e.split("|").some((alt) => {
          const word = alt.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
          return word !== "" && haystack.includes(` ${word}`);
        }),
      ).length;
      if (needed.length === 0) return result("review");
      return found === needed.length ? right() : found > 0 ? result("partial", (max * found) / needed.length) : wrong();
    }
    default:
      // ai_rubric and manual: an exact match is right; anything else needs judgment.
      return key.expected.some((e) => normalizeText(e) === normalizeText(text)) ? right() : result("review");
  }
}

/** Adds up graded fields. Cells waiting for review count toward neither score nor total. */
export function totalGrades(grades: FieldGrade[]): { score: number; max: number } {
  const counted = grades.filter((g) => g.status !== "review" && g.status !== "skipped");
  const sum = (pick: (g: FieldGrade) => number) => Math.round(counted.reduce((n, g) => n + pick(g), 0) * 100) / 100;
  return { score: sum((g) => g.score), max: sum((g) => g.max) };
}
