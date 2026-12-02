import { describe, expect, it } from "vitest";
import { compareLayouts, fieldsFromDetection, iou, visionImageSize, type DetectedField } from "./detected";
import { layoutSchema } from "./schema";

const px = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const field = (f: Partial<DetectedField> & Pick<DetectedField, "label" | "type" | "box">): DetectedField => ({
  choices: [],
  required: false,
  ...f,
});

describe("fieldsFromDetection", () => {
  const page = {
    page: 1,
    imageWidth: 1000,
    imageHeight: 2000,
    fields: [
      field({ label: "Narrative", type: "multiline", box: px(100, 1500, 800, 300) }),
      field({ label: "TIME OF TOW", type: "time", box: px(500, 100, 200, 40) }),
      field({ label: "Date of tow", type: "date", box: px(100, 100, 300, 40), required: true }),
      field({
        label: "Reason for storage",
        type: "radio",
        box: px(0, 0, 10, 10),
        choices: [
          { label: "Arrest", box: px(100, 300, 20, 20) },
          { label: "Evidence", box: px(300, 300, 20, 20) },
          { label: "Off the page", box: px(5000, 300, 20, 20) },
        ],
      }),
      field({ label: "Keys released", type: "radio", box: px(0, 0, 1, 1), choices: [{ label: "Yes", box: px(700, 300, 20, 20) }] }),
      field({ label: "Date of tow", type: "date", box: px(101, 101, 299, 39) }),
      field({ label: "Ghost", type: "text", box: px(900, 1990, 400, 400) }),
    ],
  };
  const fields = fieldsFromDetection([page]);

  it("converts pixels to page fractions, in reading order", () => {
    expect(fields.map((f) => f.key)).toEqual(["date_of_tow", "time_of_tow", "reason_for_storage", "keys_released", "narrative"]);
    expect(fields[0]).toMatchObject({ x: 0.1, y: 0.05, w: 0.3, h: 0.02, required: true, grading_method: "date_time_tolerance", tab_order: 0 });
  });

  it("groups radio choices with a box each, and turns a one-choice group into a checkbox", () => {
    const radio = fields.find((f) => f.key === "reason_for_storage");
    expect(radio?.options.map((o) => o.value)).toEqual(["arrest", "evidence"]);
    expect(radio).toMatchObject({ x: 0.1, y: 0.15, w: 0.22, h: 0.01 });
    expect(fields.find((f) => f.key === "keys_released")).toMatchObject({ field_type: "checkbox", options: [{ value: "Yes", label: "Checked" }] });
  });

  it("drops duplicates and boxes that are mostly off the page, and passes the layout schema", () => {
    expect(fields.filter((f) => f.label.toLowerCase() === "date of tow")).toHaveLength(1);
    expect(fields.some((f) => f.label === "Ghost")).toBe(false);
    expect(layoutSchema.safeParse(fields).success).toBe(true);
  });
});

describe("visionImageSize", () => {
  it("shrinks a 150 DPI letter page to about 1.15 megapixels", () => {
    const { width, height } = visionImageSize(1275, 1650);
    expect(width * height).toBeLessThanOrEqual(1_150_000);
    expect(width / height).toBeCloseTo(1275 / 1650, 2);
  });
  it("leaves small images alone", () => {
    expect(visionImageSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe("compareLayouts", () => {
  it("matches fields by overlap and reports type agreement", () => {
    const [a, b] = fieldsFromDetection([
      {
        page: 1,
        imageWidth: 100,
        imageHeight: 100,
        fields: [field({ label: "A", type: "text", box: px(0, 0, 50, 10) }), field({ label: "B", type: "date", box: px(0, 50, 50, 10) })],
      },
    ]);
    const shifted = { ...b, y: b.y + 0.002, field_type: "text" as const };
    expect(iou(a, a)).toBe(1);
    expect(compareLayouts([a, b], [shifted])).toMatchObject({ matched: 1, expected: 2, found: 1, typeAgreement: 0 });
  });
});
