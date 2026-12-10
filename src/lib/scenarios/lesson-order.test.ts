import { describe, expect, it } from "vitest";
import { lessonOrder, looseLessons, nextInAssignment } from "./lesson-order";

const l = (id: string, done = false) => ({ id, title: id.toUpperCase(), done });

// A course across two modules (a1, a2 from module A; b1 from module B), and a lesson assigned on its own (c3).
const work = {
  lessons: [l("c3"), l("a1"), l("a2"), l("b1")],
  courses: [{ id: "course", title: "Report Writing", lessons: [l("a1"), l("a2"), l("b1")] }],
};

describe("lessonOrder", () => {
  it("puts each course's lessons first, as the card shows them, then the others", () => {
    expect(lessonOrder(work).map((x) => x.id)).toEqual(["a1", "a2", "b1", "c3"]);
    expect(looseLessons(work).map((x) => x.id)).toEqual(["c3"]);
  });

  it("lists a lesson in two courses once", () => {
    const twice = { lessons: [l("a1"), l("b1")], courses: [{ id: "x", title: "X", lessons: [l("a1")] }, { id: "y", title: "Y", lessons: [l("a1"), l("b1")] }] };
    expect(lessonOrder(twice).map((x) => x.id)).toEqual(["a1", "b1"]);
  });
});

describe("nextInAssignment", () => {
  const order = lessonOrder(work);

  it("goes on into the next module of a course, not back to the module", () => {
    expect(nextInAssignment(order, "a2", new Set(["a1"]))?.id).toBe("b1");
  });

  it("comes round to a lesson skipped earlier", () => {
    expect(nextInAssignment(order, "c3", new Set(["a2", "b1"]))?.id).toBe("a1");
  });

  it("is null after the last lesson left, and for a lesson that isn't in the assignment", () => {
    expect(nextInAssignment(order, "c3", new Set(["a1", "a2", "b1"]))).toBeNull();
    expect(nextInAssignment(order, "zz", new Set())).toBeNull();
  });
});
