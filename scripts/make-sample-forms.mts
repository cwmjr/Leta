// Generates fictional sample forms for development and tests:
//   fixtures/forms/sample-storage-form.pdf       fillable (AcroForm) version
//   fixtures/forms/sample-storage-form-flat.pdf  the same page with no fields, like a scan
//
//   node scripts/make-sample-forms.mts
//
// The agency, form number and layout are invented. Never use a real agency's form as a fixture.

import { mkdirSync, writeFileSync } from "node:fs";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

const W = 612; // US Letter, points
const H = 792;
const M = 40;

type Cell = { name: string; label: string; x: number; y: number; w: number; h?: number; kind?: "text" | "multiline" };

async function build(fillable: boolean) {
  const doc = await PDFDocument.create();
  doc.setTitle("Sample Vehicle Storage Form (fictional)");
  const page = doc.addPage([W, H]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const form = doc.getForm();

  const text = (p: PDFPage, s: string, x: number, y: number, size = 8, f: PDFFont = font) =>
    p.drawText(s, { x, y, size, font: f, color: rgb(0.1, 0.1, 0.1) });

  // Header
  text(page, "SAMPLE COUNTY POLICE DEPARTMENT (FICTIONAL)", M, H - 50, 13, bold);
  text(page, "VEHICLE STORAGE / IMPOUND REPORT", M, H - 68, 11, bold);
  text(page, "Form SC-0000 · Training sample only · Not a real agency form", M, H - 82, 7);

  const cell = (c: Cell) => {
    const h = c.h ?? 18;
    text(page, c.label, c.x, c.y + h + 3, 6.5, bold);
    page.drawRectangle({ x: c.x, y: c.y, width: c.w, height: h, borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 0.7 });
    if (fillable) {
      const field = form.createTextField(c.name);
      if (c.kind === "multiline") field.enableMultiline();
      field.addToPage(page, { x: c.x + 1, y: c.y + 1, width: c.w - 2, height: h - 2, borderWidth: 0 });
    }
  };
  const box = (name: string, label: string, x: number, y: number) => {
    page.drawRectangle({ x, y, width: 10, height: 10, borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 0.7 });
    text(page, label, x + 14, y + 2, 8);
    if (fillable) form.createCheckBox(name).addToPage(page, { x: x + 1, y: y + 1, width: 8, height: 8, borderWidth: 0 });
  };

  let y = H - 130;
  cell({ name: "case_number", label: "CASE NUMBER", x: M, y, w: 160 });
  cell({ name: "date_of_tow", label: "DATE OF TOW", x: M + 175, y, w: 110 });
  cell({ name: "time_of_tow", label: "TIME OF TOW", x: M + 300, y, w: 90 });
  cell({ name: "officer_badge", label: "OFFICER BADGE #", x: M + 405, y, w: 127 });

  y -= 45;
  text(page, "VEHICLE", M, y + 28, 9, bold);
  cell({ name: "vehicle_year", label: "YEAR", x: M, y, w: 60 });
  cell({ name: "vehicle_make", label: "MAKE", x: M + 70, y, w: 120 });
  cell({ name: "vehicle_model", label: "MODEL", x: M + 200, y, w: 120 });
  cell({ name: "vehicle_color", label: "COLOR", x: M + 330, y, w: 90 });
  cell({ name: "plate_state", label: "PLATE ST", x: M + 430, y, w: 102 });
  y -= 40;
  cell({ name: "plate_number", label: "LICENSE PLATE", x: M, y, w: 150 });
  cell({ name: "vin", label: "VIN", x: M + 160, y, w: 372 });

  y -= 40;
  text(page, "REASON FOR STORAGE (check one)", M, y + 16, 9, bold);
  if (fillable) {
    const reason = form.createRadioGroup("storage_reason");
    const opts = [
      ["arrest", "Driver arrested", M],
      ["evidence", "Evidence hold", M + 130],
      ["abandoned", "Abandoned", M + 260],
      ["hazard", "Traffic hazard", M + 370],
    ] as const;
    for (const [value, label, x] of opts) {
      page.drawCircle({ x: x + 5, y: y + 5, size: 5, borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 0.7 });
      text(page, label, x + 14, y + 2, 8);
      reason.addOptionToPage(value, page, { x, y, width: 10, height: 10, borderWidth: 0 });
    }
  } else {
    for (const [label, x] of [["Driver arrested", M], ["Evidence hold", M + 130], ["Abandoned", M + 260], ["Traffic hazard", M + 370]] as const) {
      page.drawCircle({ x: x + 5, y: y + 5, size: 5, borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 0.7 });
      text(page, label, x + 14, y + 2, 8);
    }
  }

  y -= 40;
  text(page, "TOW COMPANY", M, y + 28, 9, bold);
  cell({ name: "tow_company", label: "COMPANY NAME", x: M, y, w: 250 });
  if (fillable) {
    text(page, "ROTATION", M + 265, y + 21, 6.5, bold);
    const dd = form.createDropdown("tow_rotation");
    dd.addOptions(["Rotation A", "Rotation B", "Owner request"]);
    page.drawRectangle({ x: M + 265, y, width: 120, height: 18, borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 0.7 });
    dd.addToPage(page, { x: M + 266, y: y + 1, width: 118, height: 16, borderWidth: 0 });
  } else {
    cell({ name: "tow_rotation", label: "ROTATION", x: M + 265, y, w: 120 });
  }
  cell({ name: "storage_lot", label: "STORAGE LOT", x: M + 395, y, w: 137 });

  y -= 35;
  text(page, "INVENTORY", M, y + 14, 9, bold);
  box("inventory_completed", "Inventory completed", M + 80, y + 12);
  box("keys_with_vehicle", "Keys with vehicle", M + 220, y + 12);
  box("hold_placed", "Hold placed", M + 350, y + 12);
  y -= 105;
  cell({ name: "property_inventory", label: "PROPERTY LISTED (item, location in vehicle, condition)", x: M, y, w: 532, h: 100, kind: "multiline" });

  y -= 45;
  cell({ name: "damage_description", label: "EXISTING DAMAGE", x: M, y, w: 532, h: 30, kind: "multiline" });

  y -= 50;
  cell({ name: "officer_signature", label: "OFFICER SIGNATURE", x: M, y, w: 250, h: 22 });
  cell({ name: "signature_date", label: "DATE", x: M + 265, y, w: 110, h: 22 });

  text(page, "FICTIONAL TRAINING SAMPLE. CONTAINS NO REAL INFORMATION.", M, 30, 7, bold);
  return doc.save();
}

mkdirSync("fixtures/forms", { recursive: true });
writeFileSync("fixtures/forms/sample-storage-form.pdf", await build(true));
writeFileSync("fixtures/forms/sample-storage-form-flat.pdf", await build(false));
console.log("Wrote fixtures/forms/sample-storage-form.pdf and sample-storage-form-flat.pdf");
