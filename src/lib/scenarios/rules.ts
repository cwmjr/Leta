// An assignment's rules in words, and the two sets of them most people want. Pure.

import type { Assignment } from "./types";

export type AssignmentRules = Pick<Assignment, "forms_mode" | "library_open" | "tutor_allowed" | "time_limit_minutes" | "max_attempts" | "results">;

export const PRESETS: { id: string; label: string; hint: string; rules: AssignmentRules }[] = [
  {
    id: "test",
    label: "Test",
    hint: "Closed book, one try, results after review",
    rules: { forms_mode: "identify", library_open: false, tutor_allowed: false, time_limit_minutes: 90, max_attempts: 1, results: "after_review" },
  },
  {
    id: "practice",
    label: "Practice",
    hint: "Open book, as many tries as they like, results and AI feedback right away",
    rules: { forms_mode: "shown", library_open: true, tutor_allowed: true, time_limit_minutes: null, max_attempts: null, results: "immediate" },
  },
];

const hours = (m: number) => (m % 60 === 0 ? `${m / 60} ${m === 60 ? "hour" : "hours"}` : m > 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} minutes`);

/** What a trainee should know before they start. */
export function describeRules(r: AssignmentRules): string[] {
  return [
    r.time_limit_minutes ? `${hours(r.time_limit_minutes)} for each scenario, counted from when you start it` : "No time limit",
    r.library_open ? (r.tutor_allowed ? "Open book: the law, lessons and tutor stay available" : "Open book, but without the tutor") : "Closed book: the law, lessons and tutor are shut while you work",
    r.max_attempts === null ? "As many tries as you like" : r.max_attempts === 1 ? "One try" : `${r.max_attempts} tries`,
    r.results === "immediate" ? "You see your results when you hand in" : "You see your results after your FTO or an admin shows them",
  ];
}

/** The same in a few words, for lists. */
export const summarizeRules = (r: AssignmentRules): string =>
  [r.library_open ? "Open book" : "Closed book", r.time_limit_minutes && hours(r.time_limit_minutes), r.max_attempts === null ? "any number of tries" : r.max_attempts === 1 ? "one try" : `${r.max_attempts} tries`].filter(Boolean).join(" · ");
