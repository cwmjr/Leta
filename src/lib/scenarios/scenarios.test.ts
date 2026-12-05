import { describe, expect, it } from "vitest";
import { libraryProblems } from "@/lib/learn/check";
import { asBlocks, emptyTask, readContent, readKeys, scenarioMinutes, scenarioProblems, scenarioSchema, tidyScenario, type Scenario, type Task } from "./content";
import { gradeWork, inOrder, isSameDegree, POINTS, summarize, type GradeContext } from "./grade";
import type { ScoreRow } from "./types";
import { readWork, unfinished, type Work } from "./work";

const field = (key: string, extra: Partial<GradeContext["forms"][string]["fields"][number]> = {}) => ({ key, label: key.toUpperCase(), field_type: "text" as const, options: [], grading_method: "exact" as const, points: 1, ...extra });

const ctx: GradeContext = {
  formsMode: "identify",
  forms: {
    v1: { formId: "f1", name: "Storage form", fields: [field("case_no"), field("time", { field_type: "time", grading_method: "date_time_tolerance" }), field("reason", { field_type: "multiline", grading_method: "ai_rubric", points: 3 }), field("hold"), field("signature", { grading_method: "not_graded" })] },
    v2: { formId: "f2", name: "Property form", fields: [field("item")] },
  },
  laws: { s1: "§ 1 Theft", s2: "§ 2 Robbery", s3: "§ 3 Trespass", s4: "§ 4 Fraud" },
  cases: { c1: { name: "Terry", overruled: false }, c2: { name: "Old", overruled: true } },
};

const key = (fieldKey: string, expected: string[], tolerance: number | null = null) => ({ fieldKey, expected, blank: expected.length === 0, tolerance, explanation: `why ${fieldKey}`, quote: expected[0] ?? "" });

const scenario: Scenario = {
  content: {
    briefing: "You are on patrol.",
    media: null,
    narrative: "At 14:05 you found the car.",
    exhibits: [],
    tasks: [
      { id: "rep1", type: "report", title: "", instructions: "", weight: 40, reportTypeId: "", sections: [{ id: "nar1", title: "Narrative", guidance: "", required: true }, { id: "evi1", title: "Evidence", guidance: "", required: true }], criteria: [{ id: "cri1", title: "Complete", description: "All of it", points: 10 }, { id: "cri2", title: "Not graded", description: "", points: 0 }] },
      { id: "for1", type: "forms", title: "", instructions: "", weight: 20 },
      { id: "pro1", type: "procedure", title: "", instructions: "", weight: 10, steps: [{ id: "aaaa", text: "Call tow" }, { id: "bbbb", text: "Inventory" }, { id: "cccc", text: "Notify" }, { id: "dddd", text: "Leave it open" }] },
      { id: "leg1", type: "legal", title: "", instructions: "", weight: 20, askCases: true, askAction: true },
      { id: "que1", type: "questions", title: "", instructions: "", weight: 10, questions: [{ id: "q001", prompt: "Which?", kind: "single", choices: [{ id: "xxxx", text: "A" }, { id: "yyyy", text: "B" }] }, { id: "q002", prompt: "Why?", kind: "short", choices: [] }] },
    ],
  },
  keys: {
    transcript: "",
    timeline: [],
    guide: "See [[law:3f2a9c1b]].",
    tasks: {
      rep1: { type: "report", model: {}, lookFor: { cri1: "Says when the car was found." } },
      for1: { type: "forms", none: false, forms: [{ id: "fff1", formId: "f1", formVersionId: "v1", why: "A car was towed.", fields: [key("case_no", ["24-1"]), key("time", ["14:05"], 5), key("reason", ["Expired registration"]), key("hold", [])] }] },
      pro1: { type: "procedure", procedureId: "p1", correct: ["bbbb", "aaaa", "cccc"], ordered: true, why: { dddd: "Never." } },
      leg1: {
        type: "legal",
        offenses: [{ id: "off1", sectionId: "s1", degree: "Class B misdemeanor", required: true, reasoning: "He took it." }, { id: "off2", sectionId: "s3", degree: "", required: false, reasoning: "" }, { id: "off3", sectionId: "s2", degree: "", required: true, reasoning: "With force." }],
        wrong: [{ id: "wro1", sectionId: "s4", why: "Nobody was deceived." }],
        cases: [{ id: "cas1", caseId: "c1", required: true, application: "Reasonable suspicion." }],
        action: "Arrest.",
      },
      que1: { type: "questions", answers: { q001: { correct: ["yyyy"], explanation: "Because.", model: "" }, q002: { correct: [], explanation: "", model: "Policy says so." } } },
    },
  },
};

const work: Work = {
  notes: [],
  tasks: {
    rep1: { type: "report", sections: { nar1: "On 5/3 I found the car." } },
    for1: { type: "forms", forms: [{ formId: "f1", versionId: "v1", values: { case_no: "24 1", time: "1408", reason: "The registration was expired" } }, { formId: "f2", versionId: "v2", values: {} }] },
    pro1: { type: "procedure", steps: ["aaaa", "bbbb", "cccc", "dddd"] },
    leg1: { type: "legal", offenses: [{ sectionId: "s1", degree: "class b misdemeanor", reasoning: "He took the bike." }, { sectionId: "s3", degree: "", reasoning: "" }, { sectionId: "s4", degree: "", reasoning: "" }], cases: [{ caseId: "c1", application: "" }, { caseId: "c2", application: "x" }], action: "Cite him" },
    que1: { type: "questions", choices: { q001: ["yyyy"] }, text: {} },
  },
};

const grade = (w: Work = work, c: GradeContext = ctx) => gradeWork(scenario, w, c);
const by = (rows: ScoreRow[], item: string) => rows.find((r) => r.item === item);

describe("grading", () => {
  it("leaves the report to a reader, and marks a section that was left out", () => {
    const rows = grade().filter((r) => r.task_id === "rep1");
    expect(rows.map((r) => [r.item, r.status, r.max_score])).toEqual([["section:evi1", "incorrect", POINTS.emptySection], ["criterion:cri1", "review", 10]]);
    expect(by(rows, "criterion:cri1")).toMatchObject({ scored_by: null, note: "Says when the car was found." });
  });

  it("gives an empty report nothing", () => {
    const rows = grade({ ...work, tasks: { ...work.tasks, rep1: { type: "report", sections: { nar1: "  " } } } });
    expect(rows.filter((r) => r.task_id === "rep1").map((r) => [r.item, r.status])).toEqual([["criterion:cri1", "incorrect"]]);
  });

  it("checks each cell, the choice of form, and forms that aren't needed", () => {
    const rows = grade().filter((r) => r.task_id === "for1");
    expect(rows.map((r) => [r.item, r.status, r.score, r.max_score])).toEqual([
      ["form:f1", "correct", 2, 2],
      ["form:f1:case_no", "correct", 1, 1],
      ["form:f1:time", "correct", 1, 1],
      ["form:f1:reason", "review", 0, 3],
      ["form:f1:hold", "correct", 1, 1],
      ["extra:f2", "incorrect", 0, 1],
    ]);
  });

  it("counts everything on a form that wasn't done, and nothing for choosing one that was given", () => {
    const without = { ...work, tasks: { ...work.tasks, for1: { type: "forms" as const, forms: [] } } };
    expect(by(grade(without), "form:f1")).toMatchObject({ status: "incorrect", score: 0, max_score: 2 + 6, note: "A car was towed." });
    expect(by(grade(without, { ...ctx, formsMode: "shown" }), "form:f1")?.max_score).toBe(6);
    expect(by(grade(work, { ...ctx, formsMode: "shown" }), "form:f1")).toBeUndefined();
  });

  it("counts leaving forms alone when none is needed, if the trainee had to work that out", () => {
    const calm = { ...scenario, keys: { ...scenario.keys, tasks: { ...scenario.keys.tasks, for1: { type: "forms" as const, none: true, forms: [] } } } };
    const only = (forms: Extract<Work["tasks"][string], { type: "forms" }>["forms"], mode: GradeContext["formsMode"]) =>
      gradeWork(calm, { ...work, tasks: { for1: { type: "forms", forms } } }, { ...ctx, formsMode: mode }).filter((r) => r.task_id === "for1").map((r) => [r.item, r.score, r.max_score]);
    expect(only([], "identify")).toEqual([["none", 2, 2]]);
    expect(only([{ formId: "f2", versionId: "v2", values: {} }], "identify")).toEqual([["extra:f2", 0, 2]]);
    expect(only([], "shown")).toEqual([]);
    expect(scenarioProblems(calm)).toEqual([]);
  });

  it("gives half for a step out of order and marks one that doesn't belong", () => {
    const rows = grade().filter((r) => r.task_id === "pro1");
    expect(rows.map((r) => [r.item, r.score])).toEqual([["step:bbbb", 0.5], ["step:aaaa", 1], ["step:cccc", 1], ["step:dddd", 0]]);
    expect(by(rows, "step:dddd")?.note).toBe("Never.");
    expect(by(grade({ ...work, tasks: { ...work.tasks, pro1: { type: "procedure", steps: ["bbbb", "zzzz"] } } }), "step:aaaa")).toMatchObject({ status: "incorrect" });
  });

  it("finds the longest run that's in order", () => {
    expect([...inOrder(["a", "c", "b", "d"], ["a", "b", "c", "d"])]).toHaveLength(3);
    expect([...inOrder(["d", "c", "b", "a"], ["a", "b", "c", "d"])]).toHaveLength(1);
    expect([...inOrder([], ["a"])]).toHaveLength(0);
  });

  it("checks offenses, degrees and cases", () => {
    const rows = grade().filter((r) => r.task_id === "leg1");
    expect(Object.fromEntries(rows.map((r) => [r.item, [r.status, r.score, r.max_score]]))).toEqual({
      "offense:s1": ["correct", 3, 3],
      "reasoning:s1": ["review", 0, 2],
      "offense:s2": ["incorrect", 0, 5],
      "offense:s4": ["incorrect", 0, 1],
      "case:c1": ["correct", 2, 2],
      "application:c1": ["incorrect", 0, 2],
      "case:c2": ["incorrect", 0, 1],
      action: ["review", 0, 2],
    });
    expect(by(rows, "offense:s4")?.note).toBe("Nobody was deceived.");
    expect(by(rows, "case:c2")?.note).toContain("overruled");
  });

  it("gives half for the right statute at the wrong degree", () => {
    const leg1 = { ...(work.tasks.leg1 as Extract<Work["tasks"][string], { type: "legal" }>), offenses: [{ sectionId: "s1", degree: "Felony", reasoning: "x" }] };
    expect(by(grade({ ...work, tasks: { ...work.tasks, leg1 } }), "offense:s1")).toMatchObject({ status: "partial", score: 1.5 });
  });

  it("reads a degree however it's written", () => {
    expect(isSameDegree("third degree felony", "Felony, 3rd-degree")).toBe(true);
    expect(isSameDegree("Class A misdemeanor", "class a misdemeanor")).toBe(true);
    expect(isSameDegree("Class A misdemeanor", "Class B misdemeanor")).toBe(false);
    expect(isSameDegree("third degree felony", "second degree felony")).toBe(false);
    expect(isSameDegree("third degree felony", "")).toBe(false);
  });

  it("scores choices and leaves short answers to a reader", () => {
    expect(by(grade(), "question:q001")).toMatchObject({ status: "correct", score: 1 });
    expect(by(grade(), "question:q002")).toMatchObject({ status: "incorrect", note: "Policy says so." });
    const answered = { ...work, tasks: { ...work.tasks, que1: { type: "questions" as const, choices: {}, text: { q002: "It's policy" } } } };
    expect(by(grade(answered), "question:q002")).toMatchObject({ status: "review", max_score: 2 });
    expect(by(grade(answered), "question:q001")).toMatchObject({ status: "incorrect" });
  });

  it("weighs tasks, and leaves out what hasn't been scored", () => {
    const tasks = [{ id: "a", weight: 30 }, { id: "b", weight: 10 }, { id: "c", weight: 60 }];
    const s = (task_id: string, status: ScoreRow["status"], score: number, max_score: number) => ({ task_id, status, score, max_score });
    const sum = summarize(tasks, [s("a", "correct", 5, 5), s("a", "incorrect", 0, 5), s("b", "correct", 1, 1), s("c", "review", 0, 10)]);
    expect(sum).toMatchObject({ percent: 62.5, waiting: 1 });
    expect(sum.tasks[2]).toMatchObject({ percent: null, waiting: 1 });
    expect(summarize(tasks, []).percent).toBeNull();
  });

  it("copes with no work at all", () => {
    const rows = grade(readWork({}));
    expect(rows.every((r) => r.score === 0)).toBe(true);
    expect(rows.some((r) => r.status === "review")).toBe(false);
    expect(summarize(scenario.content.tasks, rows).percent).toBe(0);
  });
});

describe("scenario content", () => {
  it("accepts a complete scenario", () => {
    expect(scenarioSchema.safeParse(scenario).success).toBe(true);
    expect(scenarioProblems(scenario)).toEqual([]);
    expect(scenarioMinutes(scenario)).toBeGreaterThan(20);
  });

  it("reads a new draft", () => {
    const fresh = { content: readContent({}), keys: readKeys({}) };
    expect(scenarioSchema.safeParse(fresh).success).toBe(true);
    expect(scenarioProblems(fresh).map((p) => p.taskId)).toEqual([null, null, null]);
  });

  it("says what each new task still needs", () => {
    for (const type of ["forms", "procedure", "legal", "questions"] as const) {
      const { task, key: k } = emptyTask(type);
      const s = { content: { ...scenario.content, tasks: [task] }, keys: { ...scenario.keys, tasks: { [task.id]: k } } };
      expect(scenarioProblems(s).length).toBeGreaterThan(0);
      expect(scenarioSchema.safeParse(s).success).toBe(true);
    }
  });

  it("never stores steps or choices in the right order", () => {
    const steps = ["aaaa", "bbbb", "cccc"].map((id) => ({ id, text: id }));
    const tasks: Task[] = [
      { id: "pro1", type: "procedure", title: "", instructions: "", weight: 1, steps },
      { id: "que1", type: "questions", title: "", instructions: "", weight: 1, questions: [{ id: "q001", prompt: "Order", kind: "order", choices: steps }] },
    ];
    const tidy = tidyScenario({
      content: { ...scenario.content, tasks },
      keys: { ...scenario.keys, tasks: { pro1: { type: "procedure", procedureId: "", correct: ["aaaa", "bbbb", "cccc", "gone"], ordered: true, why: { gone: "x" } }, que1: { type: "questions", answers: { q001: { correct: ["aaaa", "bbbb", "cccc"], explanation: "", model: "" }, old1: { correct: [], explanation: "", model: "" } } }, old1: { type: "forms", none: false, forms: [] } } },
    });
    const [pro, que] = tidy.content.tasks;
    expect(pro.type === "procedure" && pro.steps.map((s) => s.id)).not.toEqual(["aaaa", "bbbb", "cccc"]);
    expect(que.type === "questions" && que.questions[0].choices.map((c) => c.id)).not.toEqual(["aaaa", "bbbb", "cccc"]);
    expect(Object.keys(tidy.keys.tasks)).toEqual(["pro1", "que1"]);
    expect(tidy.keys.tasks.pro1).toMatchObject({ correct: ["aaaa", "bbbb", "cccc"], why: {} });
    expect(tidyScenario(tidy)).toEqual(tidy);
  });

  it("lists everything it relies on, for the library checks lessons use", () => {
    const blocks = asBlocks(scenario);
    expect(blocks.blocks.map((b) => b.type)).toEqual(["text", "form_practice", "procedure", "authority", "authority", "authority", "authority", "authority"]);
    const problems = libraryProblems(blocks, { laws: { s1: 1, s3: 1, s2: 1 }, cases: {}, procedures: { p1: 1 }, forms: { v1: { fields: ctx.forms.v1.fields } } });
    expect(problems.map((p) => p.blockId.split(":")[0])).toEqual(["leg1", "leg1"]);
  });
});

describe("a trainee's work", () => {
  it("keeps what it can read", () => {
    expect(readWork({ tasks: { rep1: work.tasks.rep1, bad: { type: "nope" } }, notes: "x" })).toEqual({ tasks: { rep1: work.tasks.rep1 }, notes: [] });
    expect(readWork(null)).toEqual({ tasks: {}, notes: [] });
  });

  it("says what isn't finished", () => {
    const [report, forms, procedure, legal, questions] = scenario.content.tasks;
    expect(unfinished(report, work, null)).toEqual(["Evidence is empty"]);
    expect(unfinished(forms, work, null)).toEqual(["A selected form is empty"]);
    expect(unfinished(forms, work, [{ versionId: "v2", name: "Property form" }])).toEqual(["Property form is empty"]);
    expect(unfinished(procedure, { tasks: {}, notes: [] }, null)).toEqual(["No steps chosen"]);
    expect(unfinished(legal, work, null)).toEqual(["A statute has no explanation"]);
    expect(unfinished(questions, work, null)).toEqual(["1 question isn't answered"]);
  });

  it("records an explicit no-form answer without changing how it is scored", () => {
    const forms = scenario.content.tasks.find((task) => task.id === "for1")!;
    const legacy = readWork({ tasks: { for1: { type: "forms", forms: [] } }, notes: [] });
    const answered = readWork({ tasks: { for1: { type: "forms", forms: [], noFormsNeeded: true } }, notes: [] });
    expect(unfinished(forms, legacy, null)).toEqual(["Choose a form or indicate that none is needed"]);
    expect(unfinished(forms, answered, null)).toEqual([]);
    expect(by(grade(answered), "form:f1")).toMatchObject({ status: "incorrect", score: 0 });
  });
});
