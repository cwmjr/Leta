import { describe, expect, it } from "vitest";
import { gradeField, isBlank, normalizeText, parseDate, parseNumber, parseTime, totalGrades } from "@/lib/forms/grade-field";
import type { FormField } from "@/lib/library/types";
import { emptyBlock, estimateMinutes, lessonContentSchema, lessonProblems, requiredBlocks, tidyContent, youtubeIdFrom, type Block, type FormFieldKey, type LessonContent } from "./blocks";
import { gradeKnowledge } from "./grade";

const field = (over: Partial<FormField>): FormField => ({
  key: "f", label: "F", field_type: "text", options: [], page: 1, x: 0, y: 0, w: 0.1, h: 0.1, font_size: null, max_length: null,
  tab_order: 0, required: false, guidance: "", grading_method: "exact", points: 2, ...over,
});
const key = (over: Partial<FormFieldKey>): FormFieldKey => ({ fieldKey: "f", expected: [], blank: false, tolerance: null, explanation: "", ...over });
const status = (f: Partial<FormField>, k: Partial<FormFieldKey>, value: string | boolean | undefined) => gradeField(field(f), key(k), value).status;

describe("reading what people write in form cells", () => {
  it("ignores case, spacing and punctuation but keeps decimals", () => {
    expect(normalizeText(" 123 Main St., Apt #4 ")).toBe("123mainstapt4");
    expect(normalizeText("1,500.50")).toBe("1500.50");
    expect(normalizeText("1.5")).not.toBe(normalizeText("15"));
  });

  it("treats N/A and the like as blank", () => {
    for (const v of ["", "  ", "N/A", "n/a", "None", "--", "Not applicable", undefined, false]) expect(isBlank(v)).toBe(true);
    for (const v of ["0", "No", "Nathan", true]) expect(isBlank(v)).toBe(false);
  });

  it("reads numbers with units", () => {
    expect(parseNumber("$1,250.75")).toBe(1250.75);
    expect(parseNumber("about 12 miles")).toBe(12);
    expect(parseNumber("unknown")).toBeNull();
  });

  it("reads dates however they're written, and refuses impossible ones", () => {
    const day = parseDate("2026-03-14");
    for (const v of ["3/14/2026", "03-14-26", "March 14, 2026", "Mar 14 2026", "14 March 2026", "14th Mar 2026", "2026-03-14T09:30"]) expect(parseDate(v)).toBe(day);
    for (const v of ["2/30/2026", "13/40/2026", "soon", ""]) expect(parseDate(v)).toBeNull();
  });

  it("reads 24-hour and 12-hour times", () => {
    for (const v of ["14:05", "1405", "1405 hrs", "2:05 pm", "2:05PM", "3/14/2026 14:05", "2026-03-14T14:05", "March 14, 2026 at 2:05 p.m."]) expect(parseTime(v)).toBe(845);
    expect(parseTime("12:15 am")).toBe(15);
    expect(parseTime("noonish")).toBeNull();
  });
});

describe("grading a form field", () => {
  it("compares text without fuss over formatting", () => {
    expect(status({}, { expected: ["123 Main St"] }, "123 MAIN ST.")).toBe("correct");
    expect(status({}, { expected: ["123 Main St"] }, "124 Main St")).toBe("incorrect");
    expect(status({ grading_method: "one_of" }, { expected: ["tow", "impound"] }, "Impound")).toBe("correct");
    expect(status({}, { expected: ["x"] }, "")).toBe("incorrect");
  });

  it("knows when a field should be blank", () => {
    expect(status({}, { blank: true }, "N/A")).toBe("correct");
    expect(status({}, { blank: true }, "Smith")).toBe("incorrect");
  });

  it("allows a tolerance on times, across midnight too", () => {
    const time = { field_type: "time" as const, grading_method: "date_time_tolerance" as const };
    expect(status(time, { expected: ["22:15"], tolerance: 5 }, "22:18")).toBe("correct");
    expect(status(time, { expected: ["22:15"], tolerance: 5 }, "22:21")).toBe("incorrect");
    expect(status(time, { expected: ["23:58"], tolerance: 5 }, "00:02")).toBe("correct");
  });

  it("compares dates, and dates with times", () => {
    const date = { field_type: "date" as const, grading_method: "date_time_tolerance" as const };
    expect(status(date, { expected: ["1990-07-04"] }, "7/4/1990")).toBe("correct");
    expect(status(date, { expected: ["1990-07-04"] }, "1990-04-07")).toBe("incorrect");
    const dt = { field_type: "datetime" as const, grading_method: "date_time_tolerance" as const };
    expect(status(dt, { expected: ["2026-03-14T23:58"], tolerance: 5 }, "2026-03-15T00:01")).toBe("correct");
    expect(status(dt, { expected: ["2026-03-14T23:58"], tolerance: 5 }, "2026-03-13T23:58")).toBe("incorrect");
  });

  it("accepts a date typed another way in a plain text field only when the key is the same text", () => {
    expect(status({ field_type: "date", grading_method: "exact" }, { expected: ["March 14, 2026"] }, "2026-03-14")).toBe("correct");
  });

  it("compares numbers within a tolerance", () => {
    const num = { field_type: "number" as const, grading_method: "numeric_tolerance" as const };
    expect(status(num, { expected: ["84,210"], tolerance: 0 }, "84210")).toBe("correct");
    expect(status(num, { expected: ["100"], tolerance: 2 }, "102")).toBe("correct");
    expect(status(num, { expected: ["100"], tolerance: 2 }, "103")).toBe("incorrect");
  });

  it("gives part marks for some of the keywords", () => {
    const words = { grading_method: "keywords" as const, points: 3 };
    const g = gradeField(field(words), key({ expected: ["scratch|scratches", "left", "bumper"] }), "Scratches on LEFT door");
    expect(g).toMatchObject({ status: "partial", score: 2, max: 3 });
    expect(status(words, { expected: ["red"] }, "Ford, red")).toBe("correct");
    expect(status(words, { expected: ["red"] }, "covered")).toBe("incorrect");
  });

  it("matches choices by value or label, and ticks", () => {
    const radio = { field_type: "radio" as const, options: [{ value: "arrest", label: "Driver arrested" }, { value: "hazard", label: "Hazard" }] };
    expect(status(radio, { expected: ["Driver arrested"] }, "arrest")).toBe("correct");
    expect(status(radio, { expected: ["arrest"] }, "hazard")).toBe("incorrect");
    expect(status({ field_type: "checkbox" }, { expected: ["true"] }, true)).toBe("correct");
    expect(status({ field_type: "checkbox" }, { blank: true }, true)).toBe("incorrect");
    expect(status({ field_type: "checkbox" }, { blank: true }, undefined)).toBe("correct");
  });

  it("leaves free text for review and doesn't count it yet", () => {
    const multi = { field_type: "multiline" as const, grading_method: "ai_rubric" as const };
    expect(status(multi, { expected: ["Two scratches"] }, "Some damage")).toBe("review");
    expect(status(multi, { expected: ["Two scratches"] }, "")).toBe("incorrect");
    expect(status({ grading_method: "not_graded" }, {}, "x")).toBe("skipped");
    expect(totalGrades([gradeField(field({}), key({ expected: ["a"] }), "a"), gradeField(field(multi), key({ expected: ["b"] }), "c")])).toEqual({ score: 2, max: 2 });
  });
});

describe("knowledge checks", () => {
  const block = {
    id: "kc01", type: "knowledge_check" as const, title: "",
    questions: [
      { id: "q001", prompt: "One?", kind: "single" as const, choices: [{ id: "aaaa", text: "A" }, { id: "bbbb", text: "B" }] },
      { id: "q002", prompt: "Many?", kind: "multiple" as const, choices: [{ id: "cccc", text: "C" }, { id: "dddd", text: "D" }, { id: "eeee", text: "E" }] },
      { id: "q003", prompt: "Order?", kind: "order" as const, choices: [{ id: "zzzz", text: "First" }, { id: "ffff", text: "Second" }] },
    ],
  };
  const k = { type: "knowledge_check" as const, answers: { q001: { correct: ["bbbb"], explanation: "B." }, q002: { correct: ["cccc", "eeee"], explanation: "" }, q003: { correct: ["zzzz", "ffff"], explanation: "" } } };

  it("scores single, multiple and ordering questions", () => {
    const all = gradeKnowledge(block, k, { q001: ["bbbb"], q002: ["eeee", "cccc"], q003: ["zzzz", "ffff"] });
    expect(all).toMatchObject({ score: 3, max: 3 });
    const none = gradeKnowledge(block, k, { q001: ["aaaa"], q002: ["cccc"], q003: ["ffff", "zzzz"] });
    expect(none.score).toBe(0);
    expect(none.questions.q001).toEqual({ correct: false, correctIds: ["bbbb"], explanation: "B." });
  });

  it("isn't fooled by extra, repeated or unknown choices", () => {
    expect(gradeKnowledge(block, k, { q001: ["aaaa", "bbbb"], q002: ["cccc", "cccc", "eeee"], q003: ["zzzz", "ffff", "nope"] }).score).toBe(2);
    expect(gradeKnowledge(block, { ...k, answers: {} }, { q001: [] }).score).toBe(0);
  });

  it("doesn't show an ordering question's steps in the right order", () => {
    const tidy = tidyContent({ blocks: [block], keys: { kc01: k, gone: k } });
    const order = (tidy.blocks[0] as typeof block).questions[2].choices.map((c) => c.id);
    expect(order).toEqual(["ffff", "zzzz"]);
    expect(Object.keys(tidy.keys)).toEqual(["kc01"]);

    // Even when shuffling happens to land on the right order.
    const solved = { ...k, answers: { ...k.answers, q003: { correct: ["ffff", "zzzz"], explanation: "" } } };
    const again = tidyContent({ blocks: [block], keys: { kc01: solved } });
    expect((again.blocks[0] as typeof block).questions[2].choices.map((c) => c.id)).toEqual(["zzzz", "ffff"]);
  });
});

describe("lesson content", () => {
  const types = ["text", "authority", "worked_example", "fix_it", "practice", "knowledge_check", "form_walkthrough", "form_practice", "procedure", "clip"] as const;

  it("accepts a new block of every type as a draft, but not for publishing", () => {
    for (const type of types) {
      const { block, key: k } = emptyBlock(type);
      const content: LessonContent = { blocks: [block], keys: k ? { [block.id]: k } : {} };
      expect(lessonContentSchema.safeParse(content).success, type).toBe(true);
      expect(lessonProblems(content).length, type).toBeGreaterThan(0);
    }
  });

  it("gives interactive blocks a key and counts only them as required", () => {
    const blocks = types.map((t) => emptyBlock(t).block);
    const tidy = tidyContent({ blocks, keys: {} });
    expect(Object.values(tidy.keys).map((k) => k.type).sort()).toEqual(["fix_it", "form_practice", "knowledge_check", "practice"]);
    expect(requiredBlocks(blocks)).toHaveLength(4);
  });

  it("says when a note doesn't quote the example", () => {
    const block: Block = { id: "we01", type: "worked_example", title: "", intro: "", text: "I saw a bruise.", notes: [{ id: "n001", quote: "a bruise", note: "Specific" }, { id: "n002", quote: "a cut", note: "Wrong" }] };
    expect(lessonProblems({ blocks: [block], keys: {} }).map((p) => p.message)).toEqual([expect.stringContaining("Wrong")]);
  });

  it("refuses two blocks with one id", () => {
    const { block } = emptyBlock("text");
    expect(lessonContentSchema.safeParse({ blocks: [block, block], keys: {} }).success).toBe(false);
  });

  it("estimates time", () => {
    expect(estimateMinutes([])).toBe(1);
    expect(estimateMinutes([{ id: "t001", type: "text", title: "", body: "word ".repeat(1000) }])).toBe(5);
  });

  it("finds the video in YouTube links and nothing else", () => {
    for (const url of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ?t=43", "youtube.com/shorts/dQw4w9WgXcQ", "https://www.youtube.com/watch?list=x&v=dQw4w9WgXcQ&t=1s", "dQw4w9WgXcQ"]) expect(youtubeIdFrom(url)).toBe("dQw4w9WgXcQ");
    for (const url of ["https://vimeo.com/123", "https://evil.com/?u=https://youtu.be/dQw4w9WgXcQ", "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ", ""]) expect(youtubeIdFrom(url)).toBeNull();
  });
});
