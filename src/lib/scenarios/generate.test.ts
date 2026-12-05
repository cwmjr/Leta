import { describe, expect, it } from "vitest";
import type { FormField } from "@/lib/library/types";
import type { PackForm, SourcePack } from "@/lib/learn/generate";
import type { TutorSource } from "@/lib/tutor/refs";
import { EMPTY_CONTENT, EMPTY_KEYS, PLAIN_REPORT, emptyTask, keyOf, scenarioProblems, scenarioSchema, type Scenario } from "./content";
import { buildFormAnswers, buildScenario, describeScenario, toReportType, toScenarioPlans, withFormAnswers, type ScenarioOutput } from "./generate";

const source = (kind: "law" | "case", n: string, label: string, warnings: string[] = []): TutorSource => ({ ref: `${kind}:${n.repeat(8)}`, kind, id: `${n.repeat(8)}-0000-4000-8000-000000000000`, label, title: "", text: "", partial: false, in_training: true, warnings });
const field = (key: string, extra: Partial<FormField> = {}): FormField => ({ key, label: key.toUpperCase(), field_type: "text", options: [], page: 1, x: 0, y: 0, w: 1, h: 1, font_size: null, max_length: null, tab_order: 0, required: false, guidance: "", grading_method: "exact", points: 1, ...extra });
const form: PackForm = { ref: "F1", formId: "form-1", versionId: "ver-1", name: "Storage form", description: "", fields: [field("case_no"), field("time", { field_type: "time", grading_method: "date_time_tolerance" }), field("hold", { field_type: "checkbox" }), field("sign", { grading_method: "not_graded" }), field("odometer", { field_type: "number" })] };
const pack: SourcePack = { sources: [source("law", "a", "§ 1"), source("law", "b", "§ 2"), source("case", "c", "Terry", ["Limited by later decisions."])], forms: [form], procedures: [{ ref: "P1", id: "proc-1", title: "Towing", description: "", steps: [] }] };

const output: ScenarioOutput = {
  briefing: "You are on patrol.",
  narrative: "At 14:05 you find the car. The dispatcher gives case number 24-100.",
  exhibits: [{ title: "Dispatch log", body: "14:01 call received" }, { title: "", body: "no name" }],
  report: { instructions: "Write it up.", model: [{ section: 1, text: "On May 3 I found the car." }, { section: 9, text: "nowhere" }], look_for: [{ criterion: 1, text: "The time." }] },
  procedure: { instructions: "", ref: "procedure P1", ordered: true, steps: [{ text: "Inventory", belongs: true, why: "Policy" }, { text: "Call a tow", belongs: true, why: "" }, { text: "Leave it", belongs: false, why: "Never" }] },
  legal: {
    instructions: "",
    offenses: [{ ref: "[[law:aaaaaaaa]]", degree: "Class B", required: true, why: "He took it." }, { ref: "law:dddddddd", degree: "", required: true, why: "made up" }],
    mistakes: [{ ref: "law:aaaaaaaa", why: "listed twice" }, { ref: "law:bbbbbbbb", why: "No force." }],
    cases: [{ ref: "case:cccccccc", required: true, why: "Reasonable suspicion." }],
    action: "Cite him.",
  },
  questions: [
    { prompt: "First?", kind: "single", choices: ["A", "B"], correct: [2], explanation: "B", model: "" },
    { prompt: "Bad", kind: "single", choices: ["A", "B"], correct: [], explanation: "", model: "" },
    { prompt: "Why?", kind: "short", choices: [], correct: [], explanation: "", model: "Because." },
  ],
  guide: "He took it [[law:aaaaaaaa]] and [[policy:99999999]].",
  gaps: ["No policy on keys."],
};
const empty: Scenario = { content: EMPTY_CONTENT, keys: EMPTY_KEYS };
const all = ["report", "forms", "procedure", "legal", "questions"] as const;

describe("buildScenario", () => {
  const { scenario, notes } = buildScenario(output, pack, { current: empty, tasks: [...all], reportType: null });

  it("makes a draft that only lacks the form's answers", () => {
    expect(scenarioSchema.safeParse(scenario).success).toBe(true);
    expect(scenario.content.tasks.map((t) => t.type)).toEqual([...all]);
    expect(scenarioProblems(scenario).map((p) => p.message)).toEqual(["Choose the forms this situation needs, or say that it needs none."]);
    expect(scenario.content.exhibits).toHaveLength(1);
  });

  it("uses only statutes and cases it was given, each once", () => {
    const legal = keyOf(scenario.keys, scenario.content.tasks[3] as { id: string; type: "legal" });
    expect(legal.offenses.map((o) => [o.sectionId, o.degree])).toEqual([[pack.sources[0].id, "Class B"]]);
    expect(legal.wrong.map((w) => w.sectionId)).toEqual([pack.sources[1].id]);
    expect(notes.some((n) => n.startsWith("Left out 2 statutes and cases"))).toBe(true);
    expect(notes).toContain("Terry: Limited by later decisions.");
  });

  it("keeps the right steps in order and hides which they are", () => {
    const task = scenario.content.tasks[2];
    const key = keyOf(scenario.keys, task as { id: string; type: "procedure" });
    expect(task.type === "procedure" && key.correct.map((c) => task.steps.find((s) => s.id === c)?.text)).toEqual(["Inventory", "Call a tow"]);
    expect(key.procedureId).toBe("proc-1");
    expect(JSON.stringify(scenario.content)).not.toContain("belongs");
  });

  it("drops questions without an answer and citations of nothing", () => {
    const task = scenario.content.tasks[4];
    expect(task.type === "questions" && task.questions.map((q) => q.kind)).toEqual(["single", "short"]);
    expect(scenario.keys.guide).toBe("He took it [[law:aaaaaaaa]] and.");
    expect(notes).toContain("No policy on keys.");
  });

  it("puts the model report and criteria where they belong", () => {
    const key = keyOf(scenario.keys, scenario.content.tasks[0] as { id: string; type: "report" });
    expect(key.model).toEqual({ [PLAIN_REPORT.sections[0].id]: "On May 3 I found the car." });
    expect(key.lookFor).toEqual({ [PLAIN_REPORT.criteria[0].id]: "The time." });
    // Scoring goes by these, so staff hear which ones are missing.
    const said = notes.find((n) => n.includes("full points"));
    expect(said).toContain(PLAIN_REPORT.criteria[1].title);
    expect(said).not.toContain(PLAIN_REPORT.criteria[0].title);
  });

  it("leaves a video and a second task alone when it rewrites", () => {
    const extra = emptyTask("questions");
    const current: Scenario = {
      content: { ...scenario.content, media: { type: "youtube", youtubeId: "dQw4w9WgXcQ", start: null, end: null }, narrative: "Mine", tasks: [...scenario.content.tasks, extra.task] },
      keys: { ...scenario.keys, transcript: "Hello", tasks: { ...scenario.keys.tasks, [extra.task.id]: extra.key } },
    };
    const again = buildScenario({ ...output, narrative: "Theirs" }, pack, { current, tasks: ["report", "questions"], reportType: null }).scenario;
    expect(again.content.narrative).toBe("Mine");
    expect(again.keys.transcript).toBe("Hello");
    expect(again.content.tasks).toHaveLength(6);
    expect(again.content.tasks.map((t) => t.id).sort()).toEqual(current.content.tasks.map((t) => t.id).sort());
  });

  it("describes itself to the AI without losing the answers", () => {
    const text = JSON.stringify(describeScenario(scenario, pack));
    for (const s of ["law:aaaaaaaa", "case:cccccccc", "He took it.", "Leave it", "Because."]) expect(text).toContain(s);
  });
});

describe("buildFormAnswers", () => {
  const facts = [output.narrative];
  const cell = (f: string, answers: string[], quote: string, blank = false) => ({ field: f, answers, blank, quote, explanation: "x" });

  it("checks cells, formats and quotes", () => {
    const { answers, notes } = buildFormAnswers(
      { why: "A car is stored.", cells: [cell("time", ["1405"], "at 14:05 you find the car"), cell("case_no", ["24-100"], "not there"), cell("hold", ["false"], ""), cell("nope", ["x"], ""), cell("sign", ["x"], ""), cell("case_no", ["again"], "")], missing: ["odometer", "time"] },
      form,
      facts,
    );
    expect(answers.fields.map((f) => [f.fieldKey, f.expected, f.quote, f.blank])).toEqual([
      ["case_no", ["24-100"], "", false],
      ["time", ["14:05"], "At 14:05 you find the car", false],
      ["hold", [], "", true],
    ]);
    expect(answers.fields[1].tolerance).toBe(5);
    expect(notes).toEqual(["Storage form: left out 1 answer that didn't fit the form's cells.", "Storage form: the facts don't say this word for word, so check CASE_NO.", "Storage form: the facts don't settle ODOMETER. Add them to the facts, or leave those cells ungraded."]);
  });

  it("replaces a form's answers without touching the others", () => {
    const { task, key } = emptyTask("forms");
    const other = { id: "oth1", formId: "form-2", formVersionId: "v", why: "", fields: [] };
    const s: Scenario = { content: { ...EMPTY_CONTENT, tasks: [task] }, keys: { ...EMPTY_KEYS, tasks: { [task.id]: key.type === "forms" ? { ...key, forms: [other, { ...other, id: "old1", formId: "form-1" }] } : key } } };
    const { answers } = buildFormAnswers({ why: "New", cells: [cell("case_no", ["24-100"], "case number 24-100")], missing: [] }, form, facts);
    const forms = keyOf(withFormAnswers(s, [answers]).keys, task as { id: string; type: "forms" }).forms;
    expect(forms.map((f) => [f.formId, f.why])).toEqual([["form-2", ""], ["form-1", "New"]]);
  });
});

describe("plans", () => {
  it("keeps to what was asked for and what exists", () => {
    const plan = toScenarioPlans(
      { scenarios: [{ title: " Call  on Alder ", brief: "b", difficulty: "basic", events: ["e1", "E9"], objectives: ["O1"], tasks: ["forms", "legal"] }, { title: "Two", brief: "b", difficulty: "advanced", events: [], objectives: [], tasks: [] }, { title: "Three", brief: "b", difficulty: "basic", events: [], objectives: [], tasks: ["report"] }], gaps: [""] },
      new Map([["E1", "event-1"]]),
      new Map([["O1", "obj-1"]]),
      { count: 2, tasks: ["report", "forms"] },
    );
    expect(plan).toEqual({ scenarios: [{ title: "Call on Alder", brief: "b", difficulty: "basic", eventIds: ["event-1"], objectiveIds: ["obj-1"], tasks: ["forms"] }, { title: "Two", brief: "b", difficulty: "advanced", eventIds: [], objectiveIds: [], tasks: ["report", "forms"] }], gaps: [] });
  });

  it("cleans a report type", () => {
    const type = toReportType({ description: "d", sections: [{ title: "Narrative", guidance: "g [[policy:99999999]]", required: true }, { title: " ", guidance: "", required: false }], criteria: [{ title: "Policy", description: "", points: 500 }, { title: "Zero", description: "", points: 0 }], gaps: [] });
    expect(type.sections.map((s) => [s.title, s.guidance])).toEqual([["Narrative", "g"]]);
    expect(type.criteria.map((c) => c.points)).toEqual([100, 5]);
  });
});
