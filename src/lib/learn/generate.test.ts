import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { FormField } from "@/lib/library/types";
import { keepCitations, type TutorSource } from "@/lib/tutor/refs";
import { annotate } from "./annotate";
import { lessonContentSchema, lessonProblems, type BlockOf, type KeyOf } from "./blocks";
import { libraryProblems } from "./check";
import { blockOutputSchema, buildBlock, buildLesson, cellValue, describeBlock, finishedBlocks, lessonOutputSchema, locateQuote, planOutputSchema, toPlan, type AiBlock, type SourcePack } from "./generate";

const source = (ref: string, id: string, kind: TutorSource["kind"]): TutorSource => ({ ref, kind, id, label: ref, title: "", text: "", partial: false, in_training: true, warnings: [] });
const field = (key: string, over: Partial<FormField> = {}): FormField => ({
  key, label: key, field_type: "text", options: [], page: 1, x: 0, y: 0, w: 0.1, h: 0.1, font_size: null, max_length: null,
  tab_order: 0, required: false, guidance: "", grading_method: "exact", points: 1, ...over,
});
const LAW = "11111111-0000-4000-8000-000000000000";
const pack: SourcePack = {
  sources: [source("law:11111111", LAW, "law"), source("case:22222222", "22222222-0000-4000-8000-000000000000", "case"), source("policy:33333333", "33333333-0000-4000-8000-000000000000", "policy")],
  procedures: [{ ref: "P1", id: "44444444-0000-4000-8000-000000000000", title: "Impound", description: "", steps: [] }],
  forms: [
    {
      ref: "F1", formId: "55555555-0000-4000-8000-000000000000", versionId: "66666666-0000-4000-8000-000000000000", name: "Storage Form", description: "",
      fields: [
        field("plate"),
        field("tow_date", { field_type: "date", grading_method: "date_time_tolerance" }),
        field("tow_time", { field_type: "time", grading_method: "date_time_tolerance" }),
        field("reason", { field_type: "radio", options: [{ value: "arrest", label: "Driver arrested" }, { value: "hazard", label: "Traffic hazard" }] }),
        field("keys_left", { field_type: "checkbox" }),
        field("released_to"),
        field("sign", { field_type: "signature", grading_method: "not_graded" }),
      ],
    },
  ],
};
const ai = (fields: Partial<AiBlock> & Pick<AiBlock, "type">): AiBlock => ({ title: "", ref: "", text: "", facts: "", report: "", points: [], answer: "", questions: [], cells: [], ...fields });
const point = (text: string, quote = "", fix = "") => ({ quote, text, fix });
const build = (fields: Partial<AiBlock> & Pick<AiBlock, "type">) => {
  const notes: string[] = [];
  return { built: buildBlock(ai(fields), pack, notes, () => 0), notes };
};

describe("quotes and citations", () => {
  it("keeps only citations of what the writer was given", () => {
    expect(keepCitations("True [[law:11111111]]. Made up [[law:99999999]].", new Set(["law:11111111"]))).toEqual({ text: "True [[law:11111111]]. Made up.", dropped: ["law:99999999"] });
    expect(keepCitations("Both [[law:11111111, case:99999999]].", new Set(["law:11111111"])).text).toBe("Both [[law:11111111]].");
    expect(keepCitations("Nothing  cited.", new Set()).text).toBe("Nothing  cited.");
  });

  it("finds a quote whatever its spacing, case and quotation marks, and gives back the text's own words", () => {
    const text = "I saw a 2-inch\nred   mark on Reyes’s left cheek.";
    expect(locateQuote(text, '"red mark on reyes\'s LEFT cheek"')).toBe("red   mark on Reyes’s left cheek");
    expect(locateQuote(text, "a 2-inch red")).toBe("a 2-inch\nred");
    expect(locateQuote(text, "right cheek")).toBeNull();
    expect(locateQuote(text, "  ")).toBeNull();
  });

  it("marks each note's words once, in order, and still lists notes it can't place", () => {
    const { parts, notes } = annotate("The mark was red. The mark was new.", [
      { id: "b", quote: "new", note: "When" },
      { id: "a", quote: "The mark", note: "What" },
      { id: "c", quote: "The mark", note: "Again" },
      { id: "d", quote: "blue", note: "Lost" },
    ]);
    expect(parts.map((p) => p.text).join("")).toBe("The mark was red. The mark was new.");
    expect(parts.filter((p) => p.note).map((p) => [p.note!.number, p.text])).toEqual([[1, "The mark"], [2, "The mark"], [3, "new"]]);
    expect(notes.map((n) => n.id)).toEqual(["a", "c", "b", "d"]);
  });
});

describe("answers for form cells", () => {
  const cell = (key: string, value: string) => cellValue(pack.forms[0].fields.find((f) => f.key === key)!, value);

  it("stores them the way each kind of cell does", () => {
    expect(cell("tow_date", "March 14, 2026")).toBe("2026-03-14");
    expect(cell("tow_time", "10:15 pm")).toBe("22:15");
    expect(cell("reason", "Driver Arrested")).toBe("arrest");
    expect(cell("keys_left", "yes")).toBe("true");
    expect(cellValue(field("at", { field_type: "datetime" }), "3/14/2026 2215")).toBe("2026-03-14 22:15");
    expect(cellValue(field("miles", { field_type: "number" }), "84,210 mi")).toBe("84210");
  });

  it("refuses what the cell can't hold", () => {
    expect(cell("tow_date", "last Tuesday")).toBeNull();
    expect(cell("reason", "Owner request")).toBeNull();
    expect(cell("keys_left", "no")).toBeNull();
    expect(cell("plate", "  ")).toBeNull();
  });
});

describe("building blocks from what the AI wrote", () => {
  it("drops law and procedures that aren't in the library, and says so", () => {
    expect(build({ type: "authority", title: "Assault", ref: "law:99999999" })).toMatchObject({ built: null, notes: [expect.stringContaining("isn't in your library")] });
    expect(build({ type: "authority", ref: "policy:33333333" }).built).toBeNull();
    expect(build({ type: "procedure", ref: "P7" }).built).toBeNull();
    expect(build({ type: "authority", ref: "[[law:11111111]]", text: "Read [[law:11111111]]" }).built?.block).toMatchObject({ kind: "law", sourceId: LAW, note: "Read [[law:11111111]]" });
    for (const ref of ["P1", "p1", "[[P1]]", "procedure:P1", "Impound"]) expect(build({ type: "procedure", ref }).built?.block, ref).toMatchObject({ procedureId: pack.procedures[0].id });
  });

  it("keeps only notes whose words are in the example", () => {
    const { built, notes } = build({ type: "worked_example", report: "I saw a red mark.", points: [point("Specific", "a Red mark"), point("Not there", "a bruise")] });
    expect((built?.block as BlockOf<"worked_example">).notes).toMatchObject([{ quote: "a red mark", note: "Specific" }]);
    expect(notes).toHaveLength(1);
  });

  it("shuffles choices without losing track of the right ones", () => {
    const { built, notes } = build({
      type: "knowledge_check",
      questions: [
        { prompt: "Which?", kind: "single", choices: ["Wrong", "Right", "Also wrong"], correct: [2], explanation: "" },
        { prompt: "Order?", kind: "order", choices: ["First", "Second", "Third"], correct: [], explanation: "" },
        { prompt: "No answer", kind: "single", choices: ["A", "B"], correct: [], explanation: "" },
        { prompt: "Two answers", kind: "single", choices: ["A", "B"], correct: [1, 2], explanation: "" },
      ],
    });
    const block = built!.block as BlockOf<"knowledge_check">;
    const key = built!.key as KeyOf<"knowledge_check">;
    const right = (i: number) => key.answers[block.questions[i].id].correct.map((id) => block.questions[i].choices.find((c) => c.id === id)?.text);
    expect(block.questions).toHaveLength(2);
    expect(block.questions[0].choices.map((c) => c.text)).not.toEqual(["Wrong", "Right", "Also wrong"]);
    expect(right(0)).toEqual(["Right"]);
    expect(right(1)).toEqual(["First", "Second", "Third"]);
    expect(notes).toEqual([expect.stringContaining("2 questions")]);
  });

  it("fits a walkthrough to the form's cells", () => {
    const { built, notes } = build({
      type: "form_walkthrough", title: "Storage", ref: "F1", facts: "Facts [[law:11111111]]",
      cells: [
        { field: "plate", answers: ["ABC 123"], blank: false, explanation: "From the registration" },
        { field: "tow_time", answers: ["2215 hours"], blank: false, explanation: "" },
        { field: "released_to", answers: ["nobody"], blank: true, explanation: "Nobody has claimed it yet" },
        { field: "reason", answers: ["Owner request"], blank: false, explanation: "" },
        { field: "colour", answers: ["red"], blank: false, explanation: "" },
        { field: "plate", answers: ["again"], blank: false, explanation: "" },
      ],
    });
    const block = built!.block as BlockOf<"form_walkthrough">;
    expect(block.facts).toBe("Facts");
    expect(block.steps.map((s) => [s.fieldKey, s.value])).toEqual([["plate", "ABC 123"], ["tow_time", "22:15"], ["released_to", ""]]);
    expect(notes).toEqual([expect.stringContaining("3 steps")]);
  });

  it("turns practice answers into a key that can be graded", () => {
    const { built, notes } = build({
      type: "form_practice", ref: "f1", facts: "x",
      cells: [
        { field: "plate", answers: ["ABC 123", "ABC123", "ABC 123"], blank: false, explanation: "Facts" },
        { field: "tow_time", answers: ["22:15"], blank: false, explanation: "" },
        { field: "released_to", answers: ["ignored"], blank: true, explanation: "" },
        { field: "keys_left", answers: ["false"], blank: false, explanation: "" },
        { field: "reason", answers: ["No such choice"], blank: false, explanation: "" },
        { field: "sign", answers: ["J. Doe"], blank: false, explanation: "" },
      ],
    });
    const key = built!.key as KeyOf<"form_practice">;
    expect(key.fields).toMatchObject([
      { fieldKey: "plate", expected: ["ABC 123", "ABC123"], blank: false, tolerance: null },
      { fieldKey: "tow_time", expected: ["22:15"], tolerance: 5 },
      { fieldKey: "released_to", expected: [], blank: true },
      { fieldKey: "keys_left", expected: [], blank: true },
    ]);
    // Signatures aren't graded, so only the impossible choice counts as left out.
    expect(notes).toEqual([expect.stringContaining("1 answer")]);
  });

  it("gives a lesson that passes the same checks as one written by hand", () => {
    const output: z.infer<typeof lessonOutputSchema> = {
      gaps: ["The policy doesn't say who pays for the tow.  "],
      blocks: [
        ai({ type: "text", title: "Why", text: "You may tow it [[policy:33333333]]." }),
        ai({ type: "fix_it", facts: "Facts", report: "The car was towed.", points: [point("Doesn't say who", "was towed", "Name the company")], answer: "Ace Towing towed the car." }),
        ai({ type: "practice", text: "Write it.", facts: "Facts", points: [point("Says why")], answer: "Because." }),
        ai({ type: "text", text: "  " }),
      ],
    };
    const { content, notes } = buildLesson(output, pack);
    expect(content.blocks.map((b) => b.type)).toEqual(["text", "fix_it", "practice"]);
    expect(notes).toEqual(["The policy doesn't say who pays for the tow."]);
    expect(lessonContentSchema.safeParse(content).success).toBe(true);
    expect(lessonProblems(content)).toEqual([]);
  });

  it("tells the reviewer when a lesson has nothing to do in it", () => {
    const { notes } = buildLesson({ gaps: [], blocks: [ai({ type: "text", text: "Read this." })] }, pack);
    expect(notes).toEqual([expect.stringContaining("no exercise")]);
  });

  it("keeps the finished blocks of a lesson that was cut off", () => {
    const done = ai({ type: "text", text: "Finished" });
    expect(finishedBlocks({ blocks: [done, { type: "text", title: "Half" }, { type: "fix_it" }] })).toEqual([done]);
    expect(finishedBlocks({ blocks: [done] })).toEqual([]);
    for (const nothing of [undefined, null, {}, { blocks: "x" }]) expect(finishedBlocks(nothing)).toEqual([]);
  });

  it("can show a block back to the AI and get the same block", () => {
    const { built } = build({
      type: "knowledge_check",
      questions: [
        { prompt: "Which?", kind: "multiple", choices: ["A", "B", "C"], correct: [1, 3], explanation: "Both" },
        { prompt: "Order?", kind: "order", choices: ["First", "Second"], correct: [], explanation: "" },
      ],
    });
    const back = describeBlock(built!.block, built!.key, pack)!;
    const right = back.questions[0].correct.map((n) => back.questions[0].choices[n - 1]).sort();
    expect(right).toEqual(["A", "C"]);
    expect(back.questions[1].choices).toEqual(["First", "Second"]);

    const form = ai({ type: "form_practice", ref: "F1", text: "Fill it in.", facts: "x", cells: [{ field: "plate", answers: ["ABC 123"], blank: false, explanation: "Facts" }, { field: "released_to", answers: [], blank: true, explanation: "" }] });
    const made = build(form).built!;
    expect(describeBlock(made.block, made.key, pack)).toEqual(form);
  });
});

describe("planning", () => {
  it("keeps only categories and objectives that were listed", () => {
    const plan = toPlan(
      {
        title: "  Impounds ", description: "", category: "c2", gaps: [" "],
        lessons: [
          { title: "One", summary: "", brief: "Teach it", parts: ["report", "law", "law"], objectives: ["O1", "o1", "O9"] },
          { title: " ", summary: "", brief: "", parts: [], objectives: [] },
        ],
      },
      new Map([["C2", "cat"]]),
      new Map([["O1", "obj"]]),
    );
    expect(plan).toMatchObject({ title: "Impounds", categoryId: "cat", gaps: [], lessons: [{ title: "One", parts: ["law", "report"], objectiveIds: ["obj"] }] });
    expect(plan.lessons).toHaveLength(1);
  });
});

describe("what the AI is asked to return", () => {
  // Providers refuse a schema whose grammar is too large, which a choice between block shapes is, and
  // the run would only fail once it's live.
  it("has one shape, without choices between shapes", () => {
    for (const schema of [planOutputSchema, lessonOutputSchema, blockOutputSchema]) expect(JSON.stringify(z.toJSONSchema(schema))).not.toMatch(/"(?:oneOf|anyOf)"/);
  });
});

describe("checking a lesson against the library", () => {
  const form = pack.forms[0];
  const practice: BlockOf<"form_practice"> = { id: "fp01", type: "form_practice", title: "", formId: form.formId, formVersionId: form.versionId, instructions: "", facts: "x" };
  const available = { laws: { [LAW]: true }, cases: {}, procedures: {}, forms: { [form.versionId]: form } };

  it("notices anything that's gone", () => {
    const gone = libraryProblems(
      {
        blocks: [
          { id: "a001", type: "authority", title: "", kind: "law", sourceId: LAW, note: "" },
          { id: "a002", type: "authority", title: "", kind: "case", sourceId: LAW, note: "" },
          { id: "p001", type: "procedure", title: "", procedureId: "x", note: "" },
          { ...practice, id: "fp02", formVersionId: "old" },
        ],
        keys: {},
      },
      available,
    );
    expect(gone.map((p) => p.blockId)).toEqual(["a002", "p001", "fp02"]);
  });

  it("needs an answer for every cell it checks, except ticks and cells left empty", () => {
    const answer = (fieldKey: string, over = {}) => ({ fieldKey, expected: [], blank: false, tolerance: null, explanation: "", ...over });
    const problems = libraryProblems(
      { blocks: [practice], keys: { fp01: { type: "form_practice", fields: [answer("plate"), answer("released_to", { blank: true }), answer("keys_left"), answer("no_such_cell")] } } },
      available,
    );
    expect(problems.map((p) => p.message)).toEqual([expect.stringContaining("1 answer is for cells"), expect.stringContaining('"plate"')]);
  });
});
