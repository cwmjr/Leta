import { describe, expect, it } from "vitest";
import { lessonContentSchema, type Block, type BlockOf } from "./blocks";
import { adaptLesson, type DemoLesson } from "./copy";

const LAW = "11111111-0000-4000-8000-000000000000";
const OTHER = "22222222-0000-4000-8000-000000000000";
const FORM = "33333333-0000-4000-8000-000000000000";
const PROCEDURE = "44444444-0000-4000-8000-000000000000";
const lesson = (blocks: Block[], keys: DemoLesson["keys"] = {}): DemoLesson => ({
  title: "T", summary: "", brief: "", ai_generated: true, blocks, keys,
  names: { "law:11111111": "Code § 1", "law:22222222": "Code § 2", "policy:55555555": "Manual, p. 1", "form:33333333": "Storage Form", "procedure:44444444": "Impound" },
});
const adapt = (blocks: Block[], keys?: DemoLesson["keys"]) => adaptLesson(lesson(blocks, keys), new Set(["law:11111111"]));

describe("copying a demo lesson", () => {
  it("keeps law the agency uses, and removes citations of anything else, saying what they were", () => {
    const { content, notes } = adapt([{ id: "t001", type: "text", title: "", body: "Law [[law:11111111]]. Other law [[law:22222222]]. Policy [[policy:55555555]]." }]);
    expect(content.blocks[0]).toMatchObject({ body: "Law [[law:11111111]]. Other law. Policy." });
    expect(notes).toEqual([expect.stringContaining("Copied from"), expect.stringContaining("Manual, p. 1"), expect.stringContaining("Code § 2")]);
  });

  it("keeps a statute block the agency can use and leaves out one it can't", () => {
    const show = (id: string, sourceId: string): Block => ({ id, type: "authority", title: "", kind: "law", sourceId, note: "" });
    const { content, notes } = adapt([show("a001", LAW), show("a002", OTHER)]);
    expect(content.blocks.map((b) => b.id)).toEqual(["a001"]);
    expect(notes[1]).toContain("Code § 2");
  });

  it("clears the demo agency's form and procedure but keeps the answers", () => {
    const { content, notes } = adapt(
      [
        { id: "f001", type: "form_practice", title: "Fill it in", formId: FORM, formVersionId: FORM, instructions: "", facts: "Facts" },
        { id: "w001", type: "form_walkthrough", title: "", formId: FORM, formVersionId: FORM, facts: "", steps: [{ id: "s001", fieldKey: "plate", value: "ABC", why: "" }] },
        { id: "p001", type: "procedure", title: "", procedureId: PROCEDURE, note: "Follow it" },
      ],
      { f001: { type: "form_practice", fields: [{ fieldKey: "plate", expected: ["ABC"], blank: false, tolerance: null, explanation: "" }] } },
    );
    const [practice, walkthrough, procedure] = content.blocks as [BlockOf<"form_practice">, BlockOf<"form_walkthrough">, BlockOf<"procedure">];
    expect([practice.formId, practice.formVersionId, walkthrough.formVersionId, procedure.procedureId]).toEqual(["", "", "", ""]);
    expect(walkthrough.steps).toHaveLength(1);
    expect(content.keys.f001).toMatchObject({ fields: [{ fieldKey: "plate" }] });
    expect(notes.slice(1)).toEqual([expect.stringContaining("Storage Form"), expect.stringContaining("Storage Form"), expect.stringContaining("Impound")]);
    expect(lessonContentSchema.safeParse(content).success).toBe(true);
  });

  it("says only the general note when nothing had to change", () => {
    expect(adapt([{ id: "t001", type: "text", title: "", body: "Write facts." }]).notes).toHaveLength(1);
  });
});
