// Runs the real pdf.js (Node build) over the sample forms in fixtures/forms, so the field import is
// checked against what pdf.js actually reports, not a hand-written stand-in.
// Regenerate the fixtures with: node scripts/make-sample-forms.mts

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fieldsFromWidgets, widgetsFromAnnotations, type PdfAnnotation, type PdfWidget } from "./acroform";
import { layoutSchema } from "./schema";

async function widgetsOf(path: string): Promise<PdfWidget[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)) });
  const doc = await task.promise;
  const widgets: PdfWidget[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const annotations = (await page.getAnnotations({ intent: "display" })) as PdfAnnotation[];
    widgets.push(...widgetsFromAnnotations(annotations, n, page.getViewport({ scale: 1 }), pdfjs.AnnotationType.WIDGET));
  }
  await task.destroy();
  return widgets;
}

describe("importing a fillable PDF", () => {
  it("finds every field with the right type, in reading order", async () => {
    const fields = fieldsFromWidgets(await widgetsOf("fixtures/forms/sample-storage-form.pdf"));
    expect(fields.map((f) => `${f.key}:${f.field_type}`)).toEqual([
      "case_number:text",
      "date_of_tow:date",
      "time_of_tow:time",
      "officer_badge:text",
      "vehicle_year:text",
      "vehicle_make:text",
      "vehicle_model:text",
      "vehicle_color:text",
      "plate_state:text",
      "plate_number:text",
      "vin:text",
      "storage_reason:radio",
      "tow_company:text",
      "tow_rotation:select",
      "storage_lot:text",
      "inventory_completed:checkbox",
      "keys_with_vehicle:checkbox",
      "hold_placed:checkbox",
      "property_inventory:multiline",
      "damage_description:multiline",
      "officer_signature:signature",
      "signature_date:date",
    ]);
  });

  it("keeps radio choices and drop-down options", async () => {
    const fields = fieldsFromWidgets(await widgetsOf("fixtures/forms/sample-storage-form.pdf"));
    const reason = fields.find((f) => f.key === "storage_reason")!;
    expect(reason.options.map((o) => o.value)).toEqual(["arrest", "evidence", "abandoned", "hazard"]);
    expect(reason.options.every((o) => o.box && o.box.page === 1)).toBe(true);
    expect(fields.find((f) => f.key === "tow_rotation")!.options.map((o) => o.label)).toEqual([
      "Rotation A",
      "Rotation B",
      "Owner request",
    ]);
  });

  it("places boxes where they are on the page", async () => {
    const fields = fieldsFromWidgets(await widgetsOf("fixtures/forms/sample-storage-form.pdf"));
    const caseNumber = fields.find((f) => f.key === "case_number")!;
    // Drawn at x = 40pt + 1, 130pt + 18pt from the top of a 612 x 792 page.
    expect(caseNumber.x).toBeCloseTo(41 / 612, 3);
    expect(caseNumber.y).toBeCloseTo((130 - 18 + 1) / 792, 3);
    expect(caseNumber.w).toBeCloseTo(158 / 612, 3);
    expect(layoutSchema.safeParse(fields).success).toBe(true);
  });

  it("finds no fields in a flat (scanned-style) PDF", async () => {
    expect(await widgetsOf("fixtures/forms/sample-storage-form-flat.pdf")).toEqual([]);
  });
});
