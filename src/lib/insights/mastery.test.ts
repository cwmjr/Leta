import { describe, expect, it } from "vitest";
import { budgetState, byMonth, concerns, featureLabel, lastMonths, lessonsToReview, levelOf, missedByKind, spendingByFeature, strugglingWith, weakestFirst } from "./mastery";
import type { Missed, PersonResults, PersonStatus } from "./types";

const person = (over: Partial<PersonResults>): PersonResults => ({ userId: "u", percent: 70, tests: 2, skills: {}, objectives: {}, ...over });
const status = (over: Partial<PersonStatus>): PersonStatus => ({ userId: "u", percent: null, tests: 0, lessonsDone: 0, open: 0, overdue: 0, nextDue: null, waiting: 0, returned: 0, lastActive: null, ...over });

describe("levels", () => {
  it("start at 60 and 80", () => {
    expect([59.9, 60, 79.9, 80].map(levelOf)).toEqual(["weak", "fair", "fair", "good"]);
  });
  it("put the weakest first, the best proven of equals before the others", () => {
    const f = (id: string, percent: number, tests: number) => ({ id, percent, tests });
    expect(weakestFirst([f("a", 80, 1), f("b", 40, 1), f("c", 40, 5)]).map((x) => x.id)).toEqual(["c", "b", "a"]);
  });
  it("count who is below the line on each objective", () => {
    expect(strugglingWith([person({ objectives: { o1: 59, o2: 60 } }), person({ objectives: { o1: 10 } })])).toEqual(new Map([["o1", 2]]));
  });
});

describe("months", () => {
  it("run up to this one, over the turn of the year", () => {
    expect(lastMonths("2027-02-10T00:00:00Z", 4)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
  it("leave a gap where nothing happened", () => {
    expect(byMonth([{ month: "2026-12", percent: 50, tests: 1 }], "2027-01-05T00:00:00Z", 2)).toEqual([{ month: "2026-12", entry: { month: "2026-12", percent: 50, tests: 1 } }, { month: "2027-01", entry: null }]);
  });
});

describe("who needs a look", () => {
  const now = Date.parse("2026-12-20T00:00:00Z");
  it("is whoever is behind, weak or quiet", () => {
    expect(concerns(status({ overdue: 2, open: 2, percent: 41.6, lastActive: "2026-12-01T00:00:00Z" }), now)).toEqual(["2 overdue", "averages 42%", "quiet for two weeks"]);
    expect(concerns(status({ open: 1 }), now)).toEqual(["hasn't started"]);
  });
  it("isn't someone with nothing to do, or who was just here", () => {
    expect(concerns(status({}), now)).toEqual([]);
    expect(concerns(status({ open: 1, percent: 60, lastActive: "2026-12-19T00:00:00Z" }), now)).toEqual([]);
  });
});

describe("lessons to go back to", () => {
  const objectives = [{ id: "o1", code: "DV-1", title: "Exigency" }, { id: "o2", code: "DV-2", title: "Forms" }, { id: "o3", code: "DV-3", title: "Fine" }];
  const lessons = [{ id: "l1", title: "One", module: "M", objectiveIds: ["o2"] }, { id: "l2", title: "Two", module: "M", objectiveIds: ["o1", "o2"] }, { id: "l3", title: "Three", module: "M", objectiveIds: ["o3"] }];
  it("are what a reviewer asked for, then what teaches the weakest objectives", () => {
    const asked = [{ id: "l1", title: "One", module: "M", reason: "Read this again" }];
    expect(lessonsToReview(asked, person({ objectives: { o1: 70, o2: 20, o3: 95, gone: 1 } }), lessons, objectives)).toEqual([asked[0], { id: "l2", title: "Two", module: "M", reason: "Teaches DV-2 Forms" }]);
  });
  it("are none without results", () => {
    expect(lessonsToReview([], undefined, lessons, objectives)).toEqual([]);
  });
});

describe("AI budget", () => {
  it("warns from 80%, and says when it's used up", () => {
    expect([budgetState(39.99, 50), budgetState(40, 50), budgetState(49.995, 50), budgetState(0, 0), budgetState(0, 5)]).toEqual(["ok", "near", "out", "out", "ok"]);
  });
  it("adds up features that go by the same name", () => {
    expect(spendingByFeature([{ id: "tutor_search", cost: 0.1, calls: 4 }, { id: "lesson_write", cost: 2, calls: 1 }, { id: "tutor", cost: 0.4, calls: 2 }])).toEqual([{ label: "Writing lessons", cost: 2, calls: 1 }, { label: "Tutor", cost: 0.5, calls: 6 }]);
    expect(featureLabel("something_new")).toBe("Something new");
  });
});

it("groups what goes wrong by what it is", () => {
  const m = (kind: Missed["kind"]): Missed => ({ kind, label: kind, extra: false, wrong: 1, outOf: 2, scenarioId: null });
  expect(missedByKind([m("question"), m("offense"), m("question")]).map((g) => [g.kind, g.items.length])).toEqual([["offense", 1], ["question", 2]]);
});
