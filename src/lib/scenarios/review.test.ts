import { describe, expect, it } from "vitest";
import type { Scenario, Task } from "./content";
import { passages, placeComments } from "./prereview";
import { missedSources, suggestLessons, weakObjectives, type TeachingLesson } from "./remedy";
import { answerLabel, carryOver, changesBetween, inReadingOrder, returnedComments, reviewQueue, reviewState, sameAnswer, segments, textOf, trimSpan, type Names } from "./review";
import { UNREVIEWED, type ScoreRow, type SubmissionComment } from "./types";
import type { Work } from "./work";

const tasks: Task[] = [
  { id: "rep1", type: "report", title: "", instructions: "", weight: 40, reportTypeId: "", sections: [{ id: "nar1", title: "Narrative", guidance: "", required: true }], criteria: [{ id: "cri1", title: "Complete", description: "", points: 10 }] },
  { id: "for1", type: "forms", title: "", instructions: "", weight: 20 },
  { id: "pro1", type: "procedure", title: "", instructions: "", weight: 10, steps: [{ id: "aaaa", text: "Call tow" }, { id: "bbbb", text: "Inventory" }] },
  { id: "leg1", type: "legal", title: "", instructions: "", weight: 20, askCases: true, askAction: true },
  { id: "que1", type: "questions", title: "", instructions: "", weight: 10, questions: [{ id: "q001", prompt: "Which?", kind: "single", choices: [] }, { id: "q002", prompt: "Why?", kind: "short", choices: [] }] },
];
const [report, forms, procedure, legal, questions] = tasks;
const names: Names = { forms: { f1: { name: "Storage form", cells: { vin: "VIN", hold: "Hold" } } }, laws: { s1: "§ 1 Theft", s2: "§ 2 Robbery" }, cases: { c1: "Terry" } };

const work: Work = {
  notes: [],
  tasks: {
    rep1: { type: "report", sections: { nar1: "I saw the car. I saw  the “tow truck” at 1405." } },
    for1: { type: "forms", forms: [{ formId: "f1", versionId: "v1", values: { vin: "1HG", hold: true, empty: "" } }] },
    pro1: { type: "procedure", steps: ["bbbb"] },
    leg1: { type: "legal", offenses: [{ sectionId: "s1", degree: "Class B", reasoning: "He took it." }], cases: [{ caseId: "c1", application: "A reasonable stop." }], action: "" },
    que1: { type: "questions", choices: { q001: ["xxxx"] }, text: { q002: "Policy says so." } },
  },
};
const change = (id: string, response: Work["tasks"][string]): Work => ({ ...work, tasks: { ...work.tasks, [id]: response } });

const score = (task_id: string, item: string, over: Partial<ScoreRow> = {}): ScoreRow => ({ ...UNREVIEWED, task_id, item, label: item, sort_order: 0, status: "review", score: 0, max_score: 10, scored_by: null, note: "EXPECTED", ...over });
const comment = (over: Partial<SubmissionComment>): SubmissionComment => ({ id: "x", task_id: "rep1", target: "section:nar1", start_at: null, end_at: null, quote: "", category: "facts", body: "Look again", suggested: false, created_by: "u", ...over });

describe("highlights", () => {
  it("cuts a text at overlapping passages and loses nothing", () => {
    const cut = segments("abcdefgh", [{ id: "1", start_at: 1, end_at: 5 }, { id: "2", start_at: 3, end_at: 7 }, { id: "3", start_at: null, end_at: null }]);
    expect(cut).toEqual([{ text: "a", ids: [] }, { text: "bc", ids: ["1"] }, { text: "de", ids: ["1", "2"] }, { text: "fg", ids: ["2"] }, { text: "h", ids: [] }]);
    expect(segments("abc", [])).toEqual([{ text: "abc", ids: [] }]);
    expect(segments("", [])).toEqual([]);
    expect(segments("abc", [{ id: "1", start_at: 1, end_at: 99 }, { id: "2", start_at: 50, end_at: 60 }]).map((s) => s.text).join("")).toBe("abc");
  });

  it("lists comments as they're read", () => {
    const at = (id: string, start_at: number | null) => ({ id, start_at, end_at: start_at });
    expect(inReadingOrder([at("whole", null), at("b", 9), at("a", 2), at("also", null)]).map((c) => c.id)).toEqual(["a", "b", "whole", "also"]);
  });

  it("trims a selection", () => {
    expect(trimSpan("a  word b", 1, 8)).toEqual({ start: 3, end: 7, quote: "word" });
    expect(trimSpan("a   b", 1, 4)).toBeNull();
  });
});

describe("what a comment is about", () => {
  it("names what the trainee did", () => {
    expect(answerLabel(report, "section:nar1", work, names)).toBe("Narrative");
    expect(answerLabel(report, "criterion:cri1", work, names)).toBe("Complete");
    expect(answerLabel(forms, "form:f1:vin", work, names)).toBe("Storage form: VIN");
    expect(answerLabel(forms, "form:f1", work, names)).toBe("Storage form");
    expect(answerLabel(procedure, "step:bbbb", work, names)).toBe("Inventory");
    expect(answerLabel(legal, "reasoning:s1", work, names)).toBe("§ 1 Theft");
    expect(answerLabel(questions, "question:q001", work, names)).toBe("Which?");
  });

  it("never names what they missed", () => {
    expect(answerLabel(forms, "form:f2", work, names)).toBeNull();
    expect(answerLabel(procedure, "step:aaaa", work, names)).toBeNull();
    expect(answerLabel(legal, "offense:s2", work, names)).toBeNull();
    expect(answerLabel(legal, "case:c2", work, names)).toBeNull();
  });

  it("finds the words a comment can point into", () => {
    expect(textOf(report, "section:nar1", work)).toContain("tow truck");
    expect(textOf(report, "criterion:cri1", work)).toBeNull();
    expect(textOf(legal, "reasoning:s1", work)).toBe("He took it.");
    expect(textOf(questions, "question:q002", work)).toBe("Policy says so.");
    expect(textOf(forms, "form:f1:vin", work)).toBeNull();
  });
});

describe("returned work", () => {
  it("shows comments without scores, answers or suggestions", () => {
    const shown = returnedComments(
      tasks,
      work,
      names,
      [comment({ id: "late", start_at: 20, end_at: 23, quote: "the" }), comment({ id: "early", start_at: 2, end_at: 5, quote: "saw" }), comment({ id: "ai", suggested: true }), comment({ id: "missed", task_id: "leg1", target: "offense:s2" })],
      [
        score("rep1", "criterion:cri1", { scored_by: "reviewer", status: "partial", comment: "More detail" }),
        score("leg1", "reasoning:s1", { scored_by: "reviewer", status: "partial", comment: "It's a third degree felony.", suggested_note: "It's a third degree felony." }),
        score("leg1", "offense:s2", { scored_by: "reviewer", status: "incorrect", comment: "You missed robbery" }),
        score("for1", "form:f1:vin", { scored_by: "auto", status: "incorrect", comment: "" }),
      ],
    );
    expect(shown.map((c) => [c.id, c.label])).toEqual([["early", "Narrative"], ["late", "Narrative"], ["criterion:cri1", "Complete"], ["missed", ""]]);
    expect(JSON.stringify(shown)).not.toContain("EXPECTED");
    expect(JSON.stringify(shown)).not.toMatch(/robbery|third degree/i);
  });
});

describe("handing in again", () => {
  it("knows what changed", () => {
    const rewritten = change("rep1", { type: "report", sections: { nar1: "New" } });
    expect(sameAnswer(report, "criterion:cri1", work, work)).toBe(true);
    expect(sameAnswer(report, "criterion:cri1", work, rewritten)).toBe(false);
    const cell = change("for1", { type: "forms", forms: [{ formId: "f1", versionId: "v1", values: { vin: "2HG", hold: true } }] });
    expect(sameAnswer(forms, "form:f1:vin", work, cell)).toBe(false);
    expect(sameAnswer(forms, "form:f1:hold", work, cell)).toBe(true);
    expect(sameAnswer(forms, "form:f1", work, cell)).toBe(false);
    const law = change("leg1", { type: "legal", offenses: [{ sectionId: "s1", degree: "Class B", reasoning: " He took it. " }], cases: [], action: "" });
    expect(sameAnswer(legal, "reasoning:s1", work, law)).toBe(true);
    expect(sameAnswer(legal, "application:c1", work, law)).toBe(false);
    expect(sameAnswer(questions, "question:q001", work, change("que1", { type: "questions", choices: { q001: ["xxxx"] }, text: {} }))).toBe(true);
    expect(sameAnswer(questions, "question:q002", work, change("que1", { type: "questions", choices: { q001: ["xxxx"] }, text: {} }))).toBe(false);
  });

  it("shows changes so they can be read", () => {
    const show = (a: string, b: string) => changesBetween(a, b).map((c) => ({ same: "=", added: "+", removed: "-" })[c.kind] + c.text);
    expect(show("I saw the red car at noon.", "I saw the blue car at noon.")).toEqual(["=I saw the ", "-red", "+blue", "= car at noon."]);
    expect(show("A guy had hit another guy with a tire iron.", "He hit Quispe with the iron bar.")).toEqual(["-A guy had hit another guy with a tire iron", "+He hit Quispe with the iron bar", "=."]);
    expect(show("Same.", "Same.")).toEqual(["=Same."]);
    // Four words in a row are worth keeping, whatever letters are in them.
    expect(show("Red man drove the blue car home.", "Old man drove the blue car away.")).toEqual(["-Red", "+Old", "= man drove the blue car ", "-home", "+away", "=."]);
    for (const [a, b] of [["one two three four five", "one 2 three four 5 six"], ["", "new"], ["old", ""], ["a b c", "c b a"]]) {
      const changes = changesBetween(a, b);
      expect(changes.filter((c) => c.kind !== "added").map((c) => c.text).join("")).toBe(a);
      expect(changes.filter((c) => c.kind !== "removed").map((c) => c.text).join("")).toBe(b);
    }
  });

  it("keeps a person's score for what stayed the same", () => {
    const now = change("rep1", { type: "report", sections: { nar1: "New" } });
    const given = { status: "partial" as const, score: 4, scored_by: "reviewer" as const, comment: "Close", reviewed_by: "fto", reviewed_at: "2026-01-01" };
    const before = [
      score("rep1", "criterion:cri1", given),
      score("leg1", "reasoning:s1", { ...given, suggested_score: 5, suggested_note: "AI", suggested_by: "ai" }),
      score("for1", "form:f1:vin", given),
      score("que1", "question:q002", { ...given, max_score: 3 }),
      score("pro1", "step:bbbb", { status: "correct", score: 10, scored_by: "auto" }),
    ];
    const fresh = [score("rep1", "criterion:cri1"), score("leg1", "reasoning:s1"), score("for1", "form:f1:vin", { status: "incorrect", scored_by: "auto" }), score("que1", "question:q002"), score("pro1", "step:bbbb", { status: "partial", score: 5, scored_by: "auto" })];
    const [rewritten, reasoning, vin, worthMore, step] = carryOver(tasks, { work, scores: before }, { work: now, scores: fresh });
    expect(rewritten).toEqual(fresh[0]);
    expect(reasoning).toMatchObject({ ...given, original_status: "review", suggested_score: 5, suggested_note: "AI", note: "EXPECTED" });
    expect(vin).toMatchObject({ ...given, original_status: "incorrect", suggested_score: 0, suggested_by: "auto" });
    expect(worthMore).toEqual(fresh[3]);
    expect(step).toEqual(fresh[4]);
  });
});

describe("AI's comments", () => {
  const given = passages(tasks, work, names);

  it("reads everything the trainee wrote or chose", () => {
    expect(given.map((p) => [p.target, p.quotable])).toEqual([
      ["section:nar1", true],
      ["form:f1:vin", false],
      ["form:f1:hold", false],
      ["", false],
      ["offense:s1", false],
      ["reasoning:s1", true],
      ["application:c1", true],
      ["question:q002", true],
    ]);
    expect(given[2]).toMatchObject({ label: "Storage form: Hold", text: "Ticked" });
  });

  it("passes on an answer that no form is needed", () => {
    expect(passages([forms], change("for1", { type: "forms", forms: [], noFormsNeeded: true }), names)).toEqual([{ taskId: "for1", target: "", label: "Forms", text: "No form is needed", quotable: false }]);
    expect(passages([forms], change("for1", { type: "forms", forms: [] }), names)).toEqual([]);
  });

  it("finds quotes in the trainee's own words and drops made-up ones", () => {
    const say = (passage: number, quote: string, text = "Look") => ({ passage, quote, category: "facts" as const, comment: text });
    const placed = placeComments(given, { comments: [say(1, 'saw the "tow truck" at'), say(1, "I saw a tow truck"), say(1, ""), say(2, "1HG"), say(99, "x"), say(1, "saw the “tow truck” at"), say(6, "He took it.", "  ")] });
    const text = textOf(report, "section:nar1", work)!;
    expect(placed).toHaveLength(3);
    expect(text.slice(placed[0].start_at!, placed[0].end_at!)).toBe("saw  the “tow truck” at");
    expect(placed[0].quote).toBe("saw  the “tow truck” at");
    expect(placed[1]).toMatchObject({ target: "section:nar1", start_at: null, quote: "" });
    expect(placed[2]).toMatchObject({ task_id: "for1", target: "form:f1:vin", start_at: null, quote: "" });
  });
});

describe("whose turn it is", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  const s = (id: string, over = {}) => ({ id, user_id: "t1", assignment_id: "a", status: "submitted", results: "after_review", submitted_at: "2026-12-10T00:00:00Z", released_at: null, returned_at: null, ...over });

  it("knows where work is", () => {
    expect(reviewState(s("1"))).toBe("waiting");
    expect(reviewState(s("1", { released_at: "x" }))).toBe("done");
    expect(reviewState(s("1", { results: "immediate" }))).toBe("done");
    expect(reviewState(s("1", { status: "in_progress" }))).toBe("working");
    expect(reviewState(s("1", { status: "in_progress", returned_at: "x" }))).toBe("returned");
    expect(reviewState(s("1", { returned_at: "x" }))).toBe("waiting");
  });

  const work = [
    s("fresh"),
    s("old", { submitted_at: "2026-12-06T00:00:00Z" }),
    s("alone", { user_id: "t2", submitted_at: "2026-12-09T00:00:00Z" }),
    s("back", { status: "in_progress", returned_at: "2026-12-09T00:00:00Z", submitted_at: null }),
    s("done", { released_at: "x" }),
    s("practice", { assignment_id: null }),
  ];
  const ids = (q: { id: string }[]) => q.map((x) => x.id);

  it("gives an FTO everything that waits, longest first", () => {
    const q = reviewQueue(work, new Map(), null, now);
    expect([ids(q.mine), ids(q.withFto), ids(q.returned), ids(q.done)]).toEqual([["old", "alone", "fresh"], [], ["back"], ["done"]]);
  });

  it("gives an admin what has no FTO or has waited too long", () => {
    const pairs = new Map([["t1", ["fto"]]]);
    const q = reviewQueue(work, pairs, { userId: "admin" }, now);
    expect([ids(q.mine), ids(q.withFto)]).toEqual([["old", "alone"], ["fresh"]]);
    expect(ids(reviewQueue(work, new Map([["t1", ["admin"]]]), { userId: "admin" }, now).withFto)).toEqual([]);
  });
});

describe("lessons to go back to", () => {
  const scenario: Scenario = {
    content: { briefing: "", media: null, narrative: "", exhibits: [], tasks },
    keys: { transcript: "", timeline: [], guide: "", tasks: { pro1: { type: "procedure", procedureId: "p1", correct: [], ordered: true, why: {} } } },
  };
  const scores = [
    score("rep1", "criterion:cri1", { status: "partial", score: 5, scored_by: "reviewer" }),
    score("for1", "form:f1:vin", { status: "incorrect", scored_by: "auto" }),
    score("pro1", "step:bbbb", { status: "correct", score: 10, scored_by: "auto" }),
    score("leg1", "offense:s1", { status: "correct", score: 10, scored_by: "auto" }),
    score("leg1", "case:c1", { status: "incorrect", scored_by: "auto" }),
    score("que1", "question:q002"),
  ];
  const objectives = [
    { id: "o1", code: "RW-1", title: "Write it clearly", kind: "report_writing" as const },
    { id: "o2", code: "PR-1", title: "Tow", kind: "procedure" as const },
  ];
  const lesson = (id: string, covers: string[], objectiveIds: string[] = []): TeachingLesson => ({ id, title: id, module: "M", covers: covers.map((c) => ({ id: c, label: c.toUpperCase() })), objectiveIds });

  it("finds what was missed and what's weak", () => {
    expect([...missedSources(scenario, scores)]).toEqual(["f1", "c1"]);
    expect(weakObjectives(scenario, scores, objectives).map((o) => o.id)).toEqual(["o1"]);
  });

  it("puts the lessons that cover most of it first, and says why", () => {
    const found = suggestLessons(scenario, scores, objectives, [lesson("writing", [], ["o1"]), lesson("both", ["f1", "c1"]), lesson("fine", ["s1"], ["o2"]), lesson("case", ["c1"])]);
    expect(found.map((l) => [l.id, l.reason])).toEqual([["both", "Covers F1 and C1"], ["case", "Covers C1"], ["writing", "Teaches RW-1 Write it clearly"]]);
    expect(suggestLessons(scenario, scores.map((s) => ({ ...s, status: "correct", score: 10 })), objectives, [lesson("both", ["f1"], ["o1"])])).toEqual([]);
  });
});
