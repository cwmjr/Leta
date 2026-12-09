import type { CourseItem } from "./types";

// What's in a course. Pure, so the server, the Studio and tests share it.

type Item = Pick<CourseItem, "course_id" | "module_id" | "lesson_id" | "sort_order">;
type Modules<L> = { module: { id: string }; lessons: L[] }[];

/**
 * A course's lessons in the course's order, each once. `modules` decides what counts: pass only the open
 * ones (published modules, published lessons) for what trainees get.
 */
export function courseLessons<L extends { id: string }>(courseId: string, items: Item[], modules: Modules<L>): L[] {
  const out = new Map<string, L>();
  const own = items.filter((i) => i.course_id === courseId).sort((a, b) => a.sort_order - b.sort_order);
  for (const i of own) {
    const found = i.module_id ? (modules.find((m) => m.module.id === i.module_id)?.lessons ?? []) : modules.flatMap((m) => m.lessons).filter((l) => l.id === i.lesson_id);
    for (const l of found) if (!out.has(l.id)) out.set(l.id, l);
  }
  return [...out.values()];
}

/** What a course holds, as its editor shows it: whole modules and single lessons, in order. */
export type CoursePart = { kind: "module"; id: string } | { kind: "lesson"; id: string };

export const partKey = (p: CoursePart) => `${p.kind}:${p.id}`;

/**
 * Adds a part to the end. A whole module takes the place of its lessons that were there one by one, and a
 * lesson whose module is already in is left out.
 */
export function addPart(parts: CoursePart[], part: CoursePart, moduleOf: (lessonId: string) => string | undefined): CoursePart[] {
  if (parts.some((p) => partKey(p) === partKey(part))) return parts;
  if (part.kind === "lesson") {
    const owner = moduleOf(part.id);
    return parts.some((p) => p.kind === "module" && p.id === owner) ? parts : [...parts, part];
  }
  return [...parts.filter((p) => p.kind === "module" || moduleOf(p.id) !== part.id), part];
}
