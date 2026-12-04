import { describe, expect, it } from "vitest";
import type { LessonContent } from "@/lib/learn/blocks";
import type { LessonLibrary } from "@/lib/learn/types";
import type { Scenario } from "@/lib/scenarios/content";
import { carryDecisions, groundFindings, inOrderOfWeight, knownFindings, type CheckSource, type FindingsOutput, type UsedAuthority } from "./findings";
import { fixLesson, fixScenario, lessonParts, scenarioParts, type Part } from "./parts";
import { isBlocking, readable, type Finding, type NewFinding } from "./types";

const library = {
  laws: { s1: { id: "s1", citation: "§ 90-5-103", heading: "Aggravated assault" } },
  cases: { c1: { id: "c1", name: "Terry v. Ohio", citation: "392 U.S. 1 (1968)" } },
  procedures: { p1: { id: "p1", title: "Impound" } },
  forms: { v1: { versionId: "v1", formId: "f1", name: "Storage form", pages: [], fields: [{ key: "vin", label: "VIN" }] } },
} as unknown as LessonLibrary;

const lesson: LessonContent = {
  blocks: [
    { id: "b001", type: "text", title: "Degrees", body: "Aggravated assault is a second degree felony [[law:aaaaaaaa]]. Always." },
    { id: "b002", type: "fix_it", title: "", instructions: "Fix it", facts: "He ran.", flawed: "He walked." },
    { id: "b003", type: "knowledge_check", title: "", questions: [{ id: "q001", prompt: "Which?", kind: "single", choices: [{ id: "xxxx", text: "Tow it" }, { id: "yyyy", text: "Leave it" }] }] },
    { id: "b004", type: "form_practice", title: "", formId: "f1", formVersionId: "v1", instructions: "", facts: "VIN 1HG" },
    { id: "b005", type: "authority", title: "", kind: "law", sourceId: "s1", note: "" },
    { id: "b006", type: "clip", title: "", youtubeId: "", start: null, end: null, caption: "" },
  ],
  keys: {
    b002: { type: "fix_it", issues: [{ id: "i001", quote: "walked", problem: "He ran", fix: "Say ran" }], corrected: "He ran." },
    b003: { type: "knowledge_check", answers: { q001: { correct: ["xxxx"], explanation: "Policy says tow." } } },
    b004: { type: "form_practice", fields: [{ fieldKey: "vin", expected: ["1HG"], blank: false, tolerance: null, explanation: "From the dash" }] },
  },
};

const scenario: Scenario = {
  content: {
    briefing: "Go to Quarry Lane.",
    media: null,
    narrative: "The car blocked the lane.",
    exhibits: [{ id: "e001", title: "CAD log", body: "2112 dispatched" }],
    tasks: [
      { id: "leg1", type: "legal", title: "", instructions: "Decide.", weight: 1, askCases: true, askAction: true },
      { id: "pro1", type: "procedure", title: "Tow", instructions: "", weight: 1, steps: [{ id: "aaaa", text: "Call it in" }, { id: "bbbb", text: "Open the safe" }] },
      { id: "for1", type: "forms", title: "", instructions: "", weight: 1 },
    ],
  },
  keys: {
    transcript: "hidden",
    timeline: [],
    guide: "See the code.",
    tasks: {
      leg1: { type: "legal", offenses: [{ id: "o001", sectionId: "s1", degree: "third degree felony", required: true, reasoning: "He used a tire iron." }], wrong: [], cases: [{ id: "c001", caseId: "c1", required: true, application: "A stop." }], action: "Arrest him." },
      pro1: { type: "procedure", procedureId: "p1", correct: ["aaaa"], ordered: true, why: { bbbb: "Never" } },
      for1: { type: "forms", none: false, forms: [{ id: "fff1", formId: "f1", formVersionId: "v1", why: "It was towed", fields: [{ fieldKey: "vin", expected: ["1HG"], blank: false, tolerance: null, explanation: "" }] }] },
    },
  },
};

describe("laying content out", () => {
  const parts = lessonParts(lesson, library);

  it("includes the answers and says what's wrong on purpose", () => {
    expect(parts.map((p) => p.id)).toEqual(["b001", "b002", "b003", "b004", "b005", "b006"]);
    expect(parts[1].text).toContain("ON PURPOSE");
    expect(parts[1].text).toContain("The corrected report:\nHe ran.");
    expect(parts[2].text).toContain("Right: Tow it");
    expect(parts[2].text).toContain("Wrong on purpose: Leave it");
    expect(parts[3].text).toContain("VIN: 1HG (From the dash)");
    expect(parts[4].text).toContain("§ 90-5-103 Aggravated assault");
  });

  it("lays out a scenario with its facts, tasks, keys and guide", () => {
    const s = scenarioParts(scenario, library);
    expect(s.map((p) => [p.id, p.label])).toEqual([["facts", "Briefing"], ["facts", "Facts"], ["facts", "Exhibit, CAD log"], ["leg1", "Legal analysis"], ["pro1", "Tow"], ["for1", "Forms"], ["guide", "Reviewer's guide"]]);
    expect(s[3].text).toContain("§ 90-5-103 Aggravated assault, third degree felony: He used a tire iron.");
    expect(s[4].text).toContain("Steps that don't belong, ON PURPOSE:\n- Open the safe (Never)");
    expect(s[5].text).toContain("Storage form");
    // A transcript without a video isn't part of it.
    expect(JSON.stringify(s)).not.toContain("hidden");
  });
});

describe("applying a fix", () => {
  it("replaces words in a block and its answers, and nowhere else", () => {
    const fixed = fixLesson(lesson, { partId: "b001", quote: "second degree felony", replacement: "third degree felony" })!;
    expect(fixed.blocks[0]).toMatchObject({ body: "Aggravated assault is a third degree felony [[law:aaaaaaaa]]. Always." });
    expect(fixed.blocks.slice(1)).toEqual(lesson.blocks.slice(1));
    expect(lesson.blocks[0]).toMatchObject({ body: expect.stringContaining("second degree") });
    const answer = fixLesson(lesson, { partId: "b003", quote: "Policy says tow.", replacement: "Policy 4.12 says tow." })!;
    expect(answer.keys.b003).toMatchObject({ answers: { q001: { explanation: "Policy 4.12 says tow." } } });
  });

  it("refuses words that aren't in one place", () => {
    expect(fixLesson(lesson, { partId: "b001", quote: "not there", replacement: "x" })).toBeNull();
    expect(fixLesson(lesson, { partId: "gone", quote: "Always", replacement: "x" })).toBeNull();
    expect(fixLesson(lesson, { partId: "b003", quote: "Right: Tow it", replacement: "x" })).toBeNull();
    expect(fixLesson(lesson, { partId: "b001", quote: "", replacement: "x" })).toBeNull();
  });

  it("works on a scenario's facts, tasks and guide", () => {
    expect(fixScenario(scenario, { partId: "facts", quote: "2112", replacement: "2113" })!.content.exhibits[0].body).toBe("2113 dispatched");
    expect(fixScenario(scenario, { partId: "leg1", quote: "third degree felony", replacement: "second degree felony" })!.keys.tasks.leg1).toMatchObject({ offenses: [{ degree: "second degree felony" }] });
    expect(fixScenario(scenario, { partId: "guide", quote: "the code", replacement: "§ 1" })!.keys.guide).toBe("See § 1.");
    expect(fixScenario(scenario, { partId: "guide", quote: "nope", replacement: "x" })).toBeNull();
  });
});

const parts: Part[] = [
  { id: "a", label: "Block 1", text: "Aggravated assault is a second degree felony. You may open a locked briefcase during an inventory." },
  { id: "b", label: "Block 2", text: "The tow arrived at 2158. Later the tow arrived at 2204." },
];
const sources: CheckSource[] = [
  { ref: "law:aaaaaaaa", kind: "law", label: "§ 90-5-103", text: "Aggravated assault is a third degree felony, unless serious bodily injury results.", warnings: [], law_section_id: "L1" },
  { ref: "policy:bbbbbbbb", kind: "policy", label: "Manual, p. 4", text: "Locked containers shall be listed, not opened.", warnings: [], document_id: "D1" },
  { ref: "P1", kind: "procedure", label: "Procedure: Impound", text: "1. Request the rotation tow through dispatch.", warnings: [], procedure_id: "PR1" },
];
type Raw = FindingsOutput["findings"][number];
const raw = (over: Partial<Raw>): Raw => ({ part: 1, kind: "statute_conflict", severity: "high", quote: "a second degree felony", source: "law:aaaaaaaa", source_quote: "is a third degree felony, unless serious bodily injury", problem: "Wrong degree", suggestion: "Say third", replacement: "a third degree felony", ...over });
const ground = (...findings: Partial<Raw>[]) => groundFindings({ findings: findings.map(raw) }, parts, sources, ({ partId, quote }) => parts.some((p) => p.id === partId && p.text.includes(quote)));

describe("grounding", () => {
  it("keeps a finding both quotes prove", () => {
    expect(ground({})).toEqual([
      expect.objectContaining({ kind: "statute_conflict", severity: "high", part_id: "a", quote: "a second degree felony", replacement: "a third degree felony", source_label: "§ 90-5-103", law_section_id: "L1", document_id: null }),
    ]);
  });

  it("drops one about words that aren't in the content", () => {
    expect(ground({ quote: "a first degree felony" })).toEqual([]);
  });

  it("turns one its source doesn't back up into an unverified suggestion that blocks nothing", () => {
    for (const bad of [{ source_quote: "is a capital offense in every case" }, { source: "law:cccccccc" }, { source: "" }, { source_quote: "a" }]) {
      const [f] = ground(bad);
      expect(f).toMatchObject({ kind: "unverified_suggestion", severity: "low", source_label: "", source_quote: "", law_section_id: null, replacement: null });
    }
  });

  it("goes by the source for what kind of conflict it is, and by the words for where", () => {
    const [f] = ground({ part: 2, kind: "statute_conflict", quote: "open a locked briefcase", source: "[[policy:bbbbbbbb]]", source_quote: "Locked containers shall be listed, not opened", replacement: "" });
    expect(f).toMatchObject({ kind: "policy_conflict", part_id: "a", document_id: "D1", replacement: null });
    expect(ground({ kind: "missing_authority", quote: "", part: 2, source: "p1", source_quote: "Request the rotation tow through dispatch" })[0]).toMatchObject({ kind: "missing_authority", severity: "medium", part_id: "b", quote: "", procedure_id: "PR1" });
  });

  it("names sources where AI wrote their refs", () => {
    const [f] = ground({ problem: "It differs from P1 and [[law:aaaaaaaa]], not R7.", suggestion: "Align the P1 checklist." });
    expect(f).toMatchObject({ problem: "It differs from Procedure: Impound and § 90-5-103, not R7.", suggestion: "Align the Procedure: Impound checklist." });
  });

  it("wants two different places for a contradiction", () => {
    const twice = { kind: "internal_inconsistency" as const, part: 2, source: "", quote: "the tow arrived at 2204", replacement: "" };
    expect(ground({ ...twice, source_quote: "The tow arrived at 2158" })[0]).toMatchObject({ kind: "internal_inconsistency", severity: "high", source_label: "Block 2", source_quote: "The tow arrived at 2158", law_section_id: null });
    expect(ground({ ...twice, source_quote: "the tow arrived at 2204" })).toEqual([]);
    expect(ground({ ...twice, source_quote: "It arrived at noon" })).toEqual([]);
  });

  it("offers a fix only when it fits, and says nothing twice", () => {
    expect(ground({ replacement: "a second degree felony" })[0].replacement).toBeNull();
    expect(ground({}, { problem: "The degree is wrong" })).toHaveLength(1);
    expect(ground({ part: 99, quote: "" })).toEqual([]);
    expect(ground({ problem: "  " })).toEqual([]);
  });
});

describe("what the library itself says", () => {
  const used = (over: Partial<UsedAuthority>): UsedAuthority => ({ kind: "law", id: "x", label: "§ 1", partId: "a", partLabel: "Block 1", removed: false, treatment: "", treatmentNote: "", inTraining: true, ...over });
  it("finds repealed sections, overruled cases and ones trainees can't open", () => {
    const found = knownFindings([used({ removed: true, inTraining: false }), used({ id: "c", kind: "case", treatment: "overruled", treatmentNote: "By Smith." }), used({ id: "d", kind: "case", treatment: "limited" }), used({ id: "e", inTraining: false }), used({ id: "f" }), used({ id: "e", inTraining: false })]);
    expect(found.map((f) => [f.kind, f.severity])).toEqual([["outdated_source", "high"], ["outdated_source", "medium"], ["outdated_source", "low"], ["outside_training_set", "low"]]);
    expect(found[1].problem).toContain("By Smith.");
    expect(found[1].case_id).toBe("c");
  });
});

describe("decisions", () => {
  const [found] = ground({});
  const old = (over: Partial<Finding>): Finding => ({ ...found, id: "1", sort_order: 0, status: "dismissed", note: "Fine here", resolved_by: "u", resolved_at: "2026-01-01", ...over });

  it("stand for the same words and the same proof", () => {
    expect(carryDecisions([found], [old({})])[0]).toMatchObject({ status: "dismissed", note: "Fine here", resolved_by: "u" });
    expect(carryDecisions([found], [old({ quote: "is a second degree felony", problem: "Said differently" })])[0].status).toBe("dismissed");
    expect(carryDecisions([found], [old({ status: "legal_review" })])[0].status).toBe("legal_review");
  });

  it("don't stand when the source, the words or the place is another", () => {
    for (const other of [{ source_quote: "is a first degree felony" }, { law_section_id: "L2" }, { quote: "open a locked briefcase" }, { part_id: "b" }, { kind: "policy_conflict" as const }, { status: "open" as const }]) {
      expect(carryDecisions([found], [old(other)])[0]).toMatchObject({ status: "open", note: "", resolved_by: null });
    }
  });

  it("show their quotes without the code around them", () => {
    expect(readable('N["No basis to store"]')).toBe("No basis to store");
    expect(readable('B -- "No" --> N["No basis to store"]')).toBe("No → No basis to store");
    expect(readable("This comes **only from policy** [[policy:1540a9bd]].")).toBe("This comes only from policy.");
    expect(readable('He said ("Stop") and ran.')).toBe('He said ("Stop") and ran.');
    expect(readable("[[law:aaaaaaaa]]")).toBe("[[law:aaaaaaaa]]");
  });

  it("block only while a serious one isn't dismissed", () => {
    expect(isBlocking({ severity: "high", status: "open" })).toBe(true);
    expect(isBlocking({ severity: "high", status: "legal_review" })).toBe(true);
    expect(isBlocking({ severity: "high", status: "dismissed" })).toBe(false);
    expect(isBlocking({ severity: "medium", status: "open" })).toBe(false);
  });

  it("come in order of weight, then of the content", () => {
    const f = (severity: NewFinding["severity"], part_id: string) => ({ severity, part_id });
    expect(inOrderOfWeight([f("low", "a"), f("high", "b"), f("medium", "a"), f("high", "a")], parts)).toEqual([f("high", "a"), f("high", "b"), f("medium", "a"), f("low", "a")]);
  });
});
