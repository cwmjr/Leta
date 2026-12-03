import { describe, expect, it } from "vitest";
import { fieldsFromWidgets, guessTextType, labelFromName, type PdfWidget } from "./acroform";
import { toFieldKey, uniqueKey } from "./field-key";
import { boundingBox, boxFromCorners, clampBox, fromPixels, readingOrder, toPixels } from "./geometry";
import { layoutSchema } from "./schema";

const box = (page: number, x: number, y: number, w = 0.2, h = 0.03) => ({ page, x, y, w, h });

describe("geometry", () => {
  it("round-trips between page fractions and pixels at any zoom", () => {
    const b = box(1, 0.125, 0.5, 0.25, 0.05);
    for (const [w, h] of [
      [1275, 1650],
      [612, 792],
      [2550, 3300],
    ]) {
      const px = toPixels(b, w, h);
      expect(fromPixels(px, w, h, 1)).toEqual(b);
    }
  });

  it("keeps boxes on the page and above a minimum size", () => {
    expect(clampBox(box(1, 0.95, -0.1, 0.2, 0))).toEqual({ page: 1, x: 0.8, y: 0, w: 0.2, h: 0.004 });
  });

  it("builds a box from a drag in any direction", () => {
    expect(boxFromCorners(2, 0.6, 0.4, 0.2, 0.1)).toEqual({ page: 2, x: 0.2, y: 0.1, w: 0.4, h: 0.3 });
  });

  it("bounds several boxes", () => {
    expect(boundingBox([box(1, 0.1, 0.1, 0.05, 0.02), box(1, 0.3, 0.12, 0.05, 0.02)])).toEqual({
      page: 1,
      x: 0.1,
      y: 0.1,
      w: 0.25,
      h: 0.04,
    });
  });

  it("orders cells by page, then row, then left to right", () => {
    const cells = [
      { id: "p2", ...box(2, 0.1, 0.1) },
      { id: "row2-right", ...box(1, 0.6, 0.3) },
      { id: "row1-right", ...box(1, 0.6, 0.1) },
      { id: "row1-left-slightly-lower", ...box(1, 0.1, 0.104) },
      { id: "row2-left", ...box(1, 0.1, 0.3) },
    ];
    expect(readingOrder(cells).map((c) => c.id)).toEqual([
      "row1-left-slightly-lower",
      "row1-right",
      "row2-left",
      "row2-right",
      "p2",
    ]);
  });
});

describe("field keys", () => {
  it("makes snake_case keys from PDF field names", () => {
    expect(toFieldKey("Suspect DOB (mm/dd)")).toBe("suspect_dob_mm_dd");
    expect(toFieldKey("victimFirstName")).toBe("victim_first_name");
    expect(toFieldKey("1st Officer")).toBe("f_1st_officer");
    expect(toFieldKey("Café #")).toBe("cafe");
    expect(toFieldKey("***")).toBe("field");
  });

  it("de-duplicates keys", () => {
    const taken = new Set(["name", "name_2"]);
    expect(uniqueKey("name", taken)).toBe("name_3");
    expect(uniqueKey("other", taken)).toBe("other");
  });
});

describe("AcroForm import", () => {
  it("labels and types fields from their names", () => {
    expect(labelFromName("Suspect.lastName")).toBe("Last Name");
    expect(guessTextType("Suspect DOB", false)).toBe("date");
    expect(guessTextType("arrest_time", false)).toBe("time");
    expect(guessTextType("Date/Time of Arrest", false)).toBe("datetime");
    expect(guessTextType("Narrative", true)).toBe("multiline");
    expect(guessTextType("Officer Signature", false)).toBe("signature");
    expect(guessTextType("Case number", false)).toBe("text");
  });

  it("turns widgets into fields, grouping radio buttons", () => {
    const widgets: PdfWidget[] = [
      { box: box(1, 0.6, 0.1), fieldName: "Arrest Date", fieldType: "Tx" },
      { box: box(1, 0.1, 0.1), fieldName: "Victim Name", fieldType: "Tx", required: true, maxLen: 40 },
      { box: box(1, 0.1, 0.2, 0.02, 0.02), fieldName: "Injured", fieldType: "Btn", radioButton: true, buttonValue: "Yes" },
      { box: box(1, 0.2, 0.2, 0.02, 0.02), fieldName: "Injured", fieldType: "Btn", radioButton: true, buttonValue: "No" },
      { box: box(1, 0.1, 0.3, 0.02, 0.02), fieldName: "Photos taken", fieldType: "Btn", checkBox: true, exportValue: "On" },
      {
        box: box(1, 0.4, 0.3),
        fieldName: "Relationship",
        fieldType: "Ch",
        options: [
          { exportValue: "spouse", displayValue: "Spouse" },
          { exportValue: "dating", displayValue: "Dating" },
        ],
      },
      { box: box(1, 0.1, 0.9), fieldName: "Print", fieldType: "Btn", pushButton: true },
      { box: box(1, 0.1, 0.95), fieldName: "Agency ORI", fieldType: "Tx", readOnly: true },
      { box: box(2, 0.1, 0.8, 0.4, 0.05), fieldName: "Officer Signature", fieldType: "Sig" },
    ];
    const fields = fieldsFromWidgets(widgets);
    expect(fields.map((f) => [f.key, f.field_type, f.tab_order])).toEqual([
      ["victim_name", "text", 0],
      ["arrest_date", "date", 1],
      ["injured", "radio", 2],
      ["photos_taken", "checkbox", 3],
      ["relationship", "select", 4],
      ["officer_signature", "signature", 5],
    ]);
    const victim = fields[0];
    expect(victim).toMatchObject({ label: "Victim Name", required: true, max_length: 40, grading_method: "exact" });
    const injured = fields.find((f) => f.key === "injured")!;
    expect(injured.options.map((o) => o.value)).toEqual(["Yes", "No"]);
    expect(injured).toMatchObject({ x: 0.1, y: 0.2, w: 0.12, h: 0.02 });
    expect(fields.find((f) => f.key === "relationship")!.options).toHaveLength(2);
    expect(fields.find((f) => f.key === "officer_signature")!.points).toBe(0);
  });

  it("produces layouts the save schema accepts", () => {
    const fields = fieldsFromWidgets([
      { box: box(1, 0.1, 0.1), fieldName: "Name", fieldType: "Tx" },
      { box: box(1, 0.1, 0.2, 0.02, 0.02), fieldName: "Sex", fieldType: "Btn", radioButton: true, buttonValue: "M" },
      { box: box(1, 0.2, 0.2, 0.02, 0.02), fieldName: "Sex", fieldType: "Btn", radioButton: true, buttonValue: "F" },
    ]);
    expect(layoutSchema.safeParse(fields).success).toBe(true);
  });
});

describe("layout validation", () => {
  const field = {
    key: "name",
    label: "Name",
    field_type: "text" as const,
    options: [],
    ...box(1, 0.1, 0.1),
    font_size: null,
    max_length: null,
    tab_order: 0,
    required: false,
    guidance: "",
    grading_method: "exact" as const,
    points: 1,
  };

  it("rejects duplicate keys, off-page boxes and choice fields without choices", () => {
    expect(layoutSchema.safeParse([field, field]).success).toBe(false);
    expect(layoutSchema.safeParse([{ ...field, x: 0.9, w: 0.2 }]).success).toBe(false);
    expect(layoutSchema.safeParse([{ ...field, field_type: "select" }]).success).toBe(false);
    expect(layoutSchema.safeParse([{ ...field, key: "Bad Key" }]).success).toBe(false);
    expect(layoutSchema.safeParse([field]).success).toBe(true);
  });
});
