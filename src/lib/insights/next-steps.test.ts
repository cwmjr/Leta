import { describe, expect, it } from "vitest";
import { nextSteps } from "./next-steps";
import { waitText, waitingByReviewer } from "./waiting";

type Args = Parameters<typeof nextSteps>;
const now = Date.parse("2026-12-10T12:00:00Z");
const scenario = (id: string, attempts: object[] = []) => ({ scenario: { id, title: `S ${id}`, current_version_id: "v", archived_at: null }, attempts });
const work = (id: string, over: object, scenarios: object[] = [], lessons: object[] = []) => ({ assignment: { id, title: `A ${id}`, opens_at: null, due_at: null, ...over }, lessons, scenarios });
const attempt = (over: object) => ({ id: "t", status: "in_progress", returned_at: null, deadline_at: null, ...over });
const modules = [
  { module: { title: "Later" }, lessons: [{ id: "l0", title: "Zero" }], waitingFor: [{}] },
  { module: { title: "Basics" }, lessons: [{ id: "l1", title: "One" }, { id: "l2", title: "Two" }], waitingFor: [] },
] as unknown as Args[1];
const steps = (assigned: object[], done: string[] = []) => nextSteps(assigned as unknown as Args[0], modules, new Set(done), now);

describe("what to do next", () => {
  it("starts with work that came back, then open tests, then what's due, then the next lesson", () => {
    const got = steps([
      work("a", { due_at: "2026-12-20T00:00:00Z" }, [scenario("1")]),
      work("b", { due_at: "2026-12-01T00:00:00Z" }, [scenario("2")], [{ id: "x1", title: "Ex One", done: true }, { id: "x2", title: "Ex Two", done: false }]),
      work("c", {}, [scenario("3", [attempt({ id: "open", deadline_at: "2026-12-10T13:00:00Z" })])]),
      work("d", {}, [scenario("4", [attempt({ id: "back", returned_at: "2026-12-09T00:00:00Z" })])]),
    ]);
    expect(got.map((s) => s.key)).toEqual(["back", "open", "b", "a", "l1"]);
    expect(got[2]).toMatchObject({ path: "/learn/lessons/x2?a=b", note: "1 lesson and 1 scenario to do. Next: Ex Two", action: "Continue", late: true });
    expect(got[3]).toMatchObject({ path: "#a-a", note: "1 scenario to do", action: "Open assignment", late: false });
  });

  it("goes to a course's next lesson in the course's order", () => {
    const course = { id: "c", title: "Course", lessons: [{ id: "c1", title: "First", done: false }, { id: "c2", title: "Second", done: false }] };
    const got = steps([{ ...work("a", {}, [], [{ id: "c2", title: "Second", done: false }, { id: "c1", title: "First", done: false }]), courses: [course] }], ["l1", "l2"]);
    expect(got).toEqual([expect.objectContaining({ path: "/learn/lessons/c1?a=a", action: "Start", note: "2 lessons to do. Next: First" })]);
  });

  it("leaves out what's handed in, hasn't opened, or was taken away", () => {
    const gone = scenario("5");
    gone.scenario.current_version_id = null as unknown as string;
    expect(steps([work("a", {}, [scenario("1", [attempt({ status: "submitted" })])]), work("b", { opens_at: "2026-12-11T00:00:00Z" }, [scenario("2")]), work("c", {}, [gone])], ["l1", "l2"])).toEqual([]);
  });

  it("says when a test's time is up", () => {
    expect(steps([work("a", {}, [scenario("1", [attempt({ deadline_at: "2026-12-10T11:00:00Z" })])])], ["l1", "l2"])).toEqual([expect.objectContaining({ note: "Time's up", late: true, at: null, action: "Hand it in" })]);
  });
});

describe("waiting for a reviewer", () => {
  const s = (user_id: string, hoursAgo: number, over: object = {}) => ({ user_id, assignment_id: "a", status: "submitted" as const, results: "after_review" as const, submitted_at: new Date(now - hoursAgo * 3_600_000).toISOString(), released_at: null, returned_at: null, ...over });
  it("counts for each of the trainee's FTOs", () => {
    const got = waitingByReviewer([s("t1", 5), s("t1", 50), s("t2", 2), s("t1", 900, { released_at: "x" }), s("t1", 900, { assignment_id: null }), s("t1", 900, { results: "immediate" })], new Map([["t1", ["f1", "f2"]]]), now);
    expect(got).toEqual({ total: 3, longest: 50, unpaired: 1, byReviewer: new Map([["f1", { count: 2, longest: 50 }], ["f2", { count: 2, longest: 50 }]]) });
  });
  it("is said in words", () => {
    expect([0.4, 1, 47, 48, 100].map(waitText)).toEqual(["under an hour", "1 hour", "47 hours", "2 days", "4 days"]);
  });
});
