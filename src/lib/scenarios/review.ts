// What a reviewer works with: comments on a trainee's words, scores carried over to the next hand-in, and
// whose turn it is. Pure, used in the browser and on the server.

import { diffWordsWithSpace } from "diff";
import type { Task } from "./content";
import type { ScoreRow, SubmissionComment } from "./types";
import { responseOf, writtenAnswer, type Work } from "./work";

export const COMMENT_CATEGORIES = {
  praise: "Good work",
  facts: "Facts",
  writing: "Writing",
  offense: "Wrong statute",
  degree: "Wrong degree",
  case_law: "Case law",
  policy: "Policy",
  procedure: "Procedure",
  forms: "Form",
  other: "Comment",
} as const;
export type CommentCategory = keyof typeof COMMENT_CATEGORIES;
export const isCategory = (s: string): s is CommentCategory => s in COMMENT_CATEGORIES;

// ---------------------------------------------------------------------------------------------
// What a comment or a score is about
// ---------------------------------------------------------------------------------------------
/** How the things a trainee can choose are called. Forms by form id, the rest by their own id. */
export type Names = { forms: Record<string, { name: string; cells: Record<string, string> }>; laws: Record<string, string>; cases: Record<string, string> };

/**
 * The name of something the trainee did, or null when a target is about something they didn't: naming a
 * statute or form they missed would give the answer away.
 */
export function answerLabel(task: Task, target: string, work: Work, names: Names): string | null {
  const [kind, id = "", cell] = target.split(":");
  switch (task.type) {
    case "report":
      if (kind === "section") return task.sections.find((s) => s.id === id)?.title ?? null;
      return kind === "criterion" ? (task.criteria.find((c) => c.id === id)?.title ?? null) : null;
    case "forms": {
      if (!responseOf(work, task).forms.some((f) => f.formId === id)) return null;
      const form = names.forms[id];
      return cell ? [form?.name, form?.cells[cell]].filter(Boolean).join(": ") || null : (form?.name ?? null);
    }
    case "procedure":
      return responseOf(work, task).steps.includes(id) ? (task.steps.find((s) => s.id === id)?.text ?? null) : null;
    case "legal": {
      const r = responseOf(work, task);
      if (kind === "action") return "What the officer should do";
      if (kind === "offense" || kind === "reasoning") return r.offenses.some((o) => o.sectionId === id) ? (names.laws[id] ?? "A statute you chose") : null;
      if (kind === "case" || kind === "application") return r.cases.some((c) => c.caseId === id) ? (names.cases[id] ?? "A case you chose") : null;
      return null;
    }
    case "questions":
      return kind === "question" ? (task.questions.find((q) => q.id === id)?.prompt ?? null) : null;
  }
}

/** The words a comment can point into: a section of the report or a written answer. Null: nothing written. */
export function textOf(task: Task, target: string, work: Work): string | null {
  const [kind, id = ""] = target.split(":");
  if (task.type === "report") return kind === "section" ? (responseOf(work, task).sections[id] ?? "") : null;
  return writtenAnswer(task, target, work);
}

// ---------------------------------------------------------------------------------------------
// Highlights
// ---------------------------------------------------------------------------------------------
type Span = { id: string; start_at: number | null; end_at: number | null };
export type Segment = { text: string; /** The comments this piece belongs to, if any. */ ids: string[] };

/** Cuts a text where comments start and end, so passages that overlap can all be shown. */
export function segments(text: string, spans: Span[]): Segment[] {
  const placed = spans.flatMap((s) => (s.start_at !== null && s.end_at !== null && s.start_at < text.length ? [{ id: s.id, start: s.start_at, end: Math.min(s.end_at, text.length) }] : []));
  const cuts = [...new Set([0, text.length, ...placed.flatMap((p) => [p.start, p.end])])].sort((a, b) => a - b);
  return cuts.slice(0, -1).map((from, i) => ({ text: text.slice(from, cuts[i + 1]), ids: placed.filter((p) => p.start <= from && p.end >= cuts[i + 1]).map((p) => p.id) }));
}

/** Comments in the order their passages appear, with ones about the whole thing last. */
export const inReadingOrder = <T extends Span>(comments: T[]): T[] => [...comments].sort((a, b) => (a.start_at ?? Infinity) - (b.start_at ?? Infinity) || (a.end_at ?? 0) - (b.end_at ?? 0) || 0);

/** A selection without the spaces around it, or null when there's nothing in it. */
export function trimSpan(text: string, start: number, end: number): { start: number; end: number; quote: string } | null {
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return end > start ? { start, end, quote: text.slice(start, end) } : null;
}

// ---------------------------------------------------------------------------------------------
// Handing in again
// ---------------------------------------------------------------------------------------------
/** Whether what a score is about is the same in two hand-ins. */
export function sameAnswer(task: Task, item: string, before: Work, now: Work): boolean {
  const written = writtenAnswer(task, item, before);
  if (written !== null) return written.trim() === (writtenAnswer(task, item, now) ?? "").trim();
  const [, id = "", cell] = item.split(":");
  if (task.type === "forms" && cell !== undefined) {
    const value = (w: Work) => responseOf(w, task).forms.find((f) => f.formId === id)?.values[cell] ?? "";
    return value(before) === value(now);
  }
  if (task.type === "questions") return JSON.stringify(responseOf(before, task).choices[id] ?? []) === JSON.stringify(responseOf(now, task).choices[id] ?? []);
  return JSON.stringify(responseOf(before, task)) === JSON.stringify(responseOf(now, task));
}

export type Change = { kind: "same" | "added" | "removed"; text: string };
const MIN_SHARED_WORDS = 4;

/**
 * What changed between two texts. A few words that happen to be in both don't break up a rewritten sentence:
 * it's shown as taken out and put in again.
 */
export function changesBetween(before: string, now: string): Change[] {
  const parts = diffWordsWithSpace(before, now);
  const out: Change[] = [];
  let [removed, added] = ["", ""];
  const flush = () => {
    if (removed) out.push({ kind: "removed", text: removed });
    if (added) out.push({ kind: "added", text: added });
    [removed, added] = ["", ""];
  };
  for (const [i, p] of parts.entries()) {
    if (p.removed) removed += p.value;
    else if (p.added) added += p.value;
    else if ((removed || added) && i < parts.length - 1 && p.value.trim().split(/\s+/).length < MIN_SHARED_WORDS && (p.value.trim() || (removed && added))) {
      removed += p.value;
      added += p.value;
    } else {
      flush();
      out.push({ kind: "same", text: p.value });
    }
  }
  flush();
  return out;
}

/** A person's scores still stand for what the trainee didn't change. */
export function carryOver(tasks: Task[], before: { work: Work; scores: ScoreRow[] }, now: { work: Work; scores: ScoreRow[] }): ScoreRow[] {
  const given = new Map(before.scores.filter((s) => s.scored_by === "reviewer").map((s) => [`${s.task_id} ${s.item}`, s]));
  return now.scores.map((row) => {
    const old = given.get(`${row.task_id} ${row.item}`);
    const task = tasks.find((t) => t.id === row.task_id);
    if (!old || !task || old.max_score !== row.max_score || !sameAnswer(task, row.item, before.work, now.work)) return row;
    const waited = row.status === "review";
    return {
      ...row,
      status: old.status,
      score: old.score,
      scored_by: "reviewer",
      comment: old.comment,
      reviewed_by: old.reviewed_by,
      reviewed_at: old.reviewed_at,
      original_status: row.status,
      suggested_score: waited ? old.suggested_score : row.score,
      suggested_note: waited ? old.suggested_note : "",
      suggested_by: waited ? old.suggested_by : row.scored_by,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// What a trainee reads when work comes back
// ---------------------------------------------------------------------------------------------
export type ReturnedComment = { id: string; taskId: string; label: string; quote: string; category: CommentCategory; body: string };

/**
 * A reviewer's comments on returned work, without the scores, the answers, or the name of anything the
 * trainee missed. AI explains its scores by naming what was expected, so a reviewer who only accepted one
 * hasn't said anything the trainee should read yet.
 */
export function returnedComments(tasks: Task[], work: Work, names: Names, comments: SubmissionComment[], scores: ScoreRow[]): ReturnedComment[] {
  return tasks.flatMap((task) => [
    ...inReadingOrder(comments.filter((c) => c.task_id === task.id && !c.suggested)).map((c) => ({ id: c.id, taskId: task.id, label: answerLabel(task, c.target, work, names) ?? "", quote: c.quote, category: c.category, body: c.body })),
    ...scores
      .filter((s) => s.task_id === task.id && s.scored_by === "reviewer" && s.comment.trim() && s.comment.trim() !== s.suggested_note.trim())
      .flatMap((s) => {
        const label = answerLabel(task, s.item, work, names);
        return label ? [{ id: s.item, taskId: task.id, label, quote: "", category: "other" as const, body: s.comment }] : [];
      }),
  ]);
}

// ---------------------------------------------------------------------------------------------
// Whose turn it is
// ---------------------------------------------------------------------------------------------
/** After this long with an FTO, admins are asked to step in. */
export const ADMIN_STEPS_IN_AFTER_DAYS = 3;
const DAY = 86_400_000;

export type ReviewState = "working" | "returned" | "waiting" | "done";
type Reviewable = { user_id: string; assignment_id: string | null; status: string; results: string; submitted_at: string | null; released_at: string | null; returned_at: string | null };

/** Work with results that show right away needs nobody. */
export function reviewState(s: Pick<Reviewable, "status" | "results" | "released_at" | "returned_at">): ReviewState {
  if (s.status === "in_progress") return s.returned_at ? "returned" : "working";
  return s.results === "after_review" && !s.released_at ? "waiting" : "done";
}

export type ReviewQueue<T> = { mine: T[]; withFto: T[]; returned: T[]; done: T[] };

/**
 * Sorts assigned work by whose turn it is. Work goes to the trainee's FTOs. It's an admin's turn when there
 * is no FTO, when the FTO is the admin, or when it has waited too long. `viewer` null: an FTO, who only gets
 * their own trainees' work to begin with.
 */
export function reviewQueue<T extends Reviewable>(submissions: T[], ftosOf: Map<string, string[]>, admin: { userId: string } | null, now: number): ReviewQueue<T> {
  const out: ReviewQueue<T> = { mine: [], withFto: [], returned: [], done: [] };
  for (const s of submissions) {
    if (!s.assignment_id) continue;
    const state = reviewState(s);
    if (state === "returned") out.returned.push(s);
    if (state === "done") out.done.push(s);
    if (state !== "waiting") continue;
    const ftos = ftosOf.get(s.user_id) ?? [];
    const waited = now - Date.parse(s.submitted_at ?? "");
    const mine = !admin || ftos.length === 0 || ftos.includes(admin.userId) || waited > ADMIN_STEPS_IN_AFTER_DAYS * DAY;
    (mine ? out.mine : out.withFto).push(s);
  }
  const at = (s: T) => s.submitted_at ?? s.returned_at ?? "";
  // The longest wait comes first; what's finished is newest first.
  for (const list of [out.mine, out.withFto, out.returned]) list.sort((a, b) => at(a).localeCompare(at(b)));
  out.done.sort((a, b) => at(b).localeCompare(at(a)));
  return out;
}
