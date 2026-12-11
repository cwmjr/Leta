// The order of an assignment's lessons, and where a trainee goes after finishing one. Pure, so the lesson page and
// tests agree on it.

import type { AssignedLesson, AssignedWork } from "./assignments";

/** Lessons that came with the assignment on their own or with a module: the ones not in any of its courses. */
export function looseLessons({ lessons, courses }: Pick<AssignedWork, "lessons" | "courses">): AssignedLesson[] {
  return lessons.filter((l) => !courses.some((c) => c.lessons.some((x) => x.id === l.id)));
}

/** An assignment's lessons in the order its card shows them: each course's lessons, then the others. Each once. */
export function lessonOrder(work: Pick<AssignedWork, "lessons" | "courses">): AssignedLesson[] {
  const out = new Map<string, AssignedLesson>();
  for (const l of [...work.courses.flatMap((c) => c.lessons), ...looseLessons(work)]) if (!out.has(l.id)) out.set(l.id, l);
  return [...out.values()];
}

/**
 * The lesson to do after this one: the next unfinished one in the assignment's order, coming round to any skipped
 * earlier. Null when this was the last one left, or when the lesson isn't in the assignment.
 */
export function nextInAssignment(order: AssignedLesson[], lessonId: string, completed: ReadonlySet<string>): AssignedLesson | null {
  const at = order.findIndex((l) => l.id === lessonId);
  if (at < 0) return null;
  return [...order.slice(at + 1), ...order.slice(0, at)].find((l) => !completed.has(l.id)) ?? null;
}

/** Where a trainee finds an assignment, under the agency's address: its card on their home page. */
export const assignmentPath = (assignmentId: string) => `#a-${assignmentId}`;

/** A lesson, under the agency's address. Opened from an assignment, its Next and Back follow the assignment. */
export const lessonPath = (lessonId: string, assignmentId?: string | null) => `/learn/lessons/${lessonId}${assignmentId ? `?a=${assignmentId}` : ""}`;
