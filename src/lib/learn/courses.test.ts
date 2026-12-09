import { describe, expect, it } from "vitest";
import { addPart, courseLessons, type CoursePart } from "./courses";

const modules = [
  { module: { id: "m1" }, lessons: [{ id: "l1" }, { id: "l2" }] },
  { module: { id: "m2" }, lessons: [{ id: "l3" }, { id: "l4" }] },
];
const item = (course_id: string, sort_order: number, ref: { module_id?: string; lesson_id?: string }) => ({ course_id, sort_order, module_id: ref.module_id ?? null, lesson_id: ref.lesson_id ?? null });

describe("courseLessons", () => {
  it("lists a course's lessons in its order, each once", () => {
    const items = [item("c1", 1, { module_id: "m1" }), item("c1", 0, { lesson_id: "l4" }), item("c1", 2, { lesson_id: "l1" }), item("c2", 0, { module_id: "m2" })];
    expect(courseLessons("c1", items, modules).map((l) => l.id)).toEqual(["l4", "l1", "l2"]);
  });

  it("leaves out what isn't open", () => {
    const items = [item("c1", 0, { module_id: "m9" }), item("c1", 1, { lesson_id: "l9" }), item("c1", 2, { lesson_id: "l3" })];
    expect(courseLessons("c1", items, modules).map((l) => l.id)).toEqual(["l3"]);
  });
});

describe("addPart", () => {
  const moduleOf = (id: string) => ({ l1: "m1", l2: "m1", l3: "m2" })[id];

  it("adds to the end, once", () => {
    const parts: CoursePart[] = [{ kind: "lesson", id: "l3" }];
    expect(addPart(parts, { kind: "lesson", id: "l1" }, moduleOf)).toEqual([...parts, { kind: "lesson", id: "l1" }]);
    expect(addPart(parts, { kind: "lesson", id: "l3" }, moduleOf)).toBe(parts);
  });

  it("swaps a module's single lessons for the whole module", () => {
    const parts: CoursePart[] = [{ kind: "lesson", id: "l1" }, { kind: "lesson", id: "l3" }, { kind: "lesson", id: "l2" }];
    expect(addPart(parts, { kind: "module", id: "m1" }, moduleOf)).toEqual([{ kind: "lesson", id: "l3" }, { kind: "module", id: "m1" }]);
  });

  it("skips a lesson whose module is already in", () => {
    const parts: CoursePart[] = [{ kind: "module", id: "m1" }];
    expect(addPart(parts, { kind: "lesson", id: "l2" }, moduleOf)).toBe(parts);
  });
});
