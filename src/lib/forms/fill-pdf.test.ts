// Fills in the sample forms and reads the result back with pdf.js, to see that every answer is where its
// cell is, also on pages that are turned.

import { readFileSync } from "node:fs";
import { PDFDocument, degrees } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { fieldsFromWidgets, widgetsFromAnnotations, type PdfAnnotation } from "./acroform";
import { fillForm, printable, shownSize, toPdf, wrap, type Frame } from "./fill-pdf";

const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
const sample = () => new Uint8Array(readFileSync("fixtures/forms/sample-storage-form.pdf"));

async function fieldsOf(bytes: Uint8Array) {
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const page = await (await task.promise).getPage(1);
  const widgets = widgetsFromAnnotations((await page.getAnnotations({ intent: "display" })) as PdfAnnotation[], 1, page.getViewport({ scale: 1 }), pdfjs.AnnotationType.WIDGET);
  await task.destroy();
  return fieldsFromWidgets(widgets);
}

/** Every piece of text on a page, with where its baseline starts as a share of the page as it's shown. */
async function textOf(bytes: Uint8Array, number: number) {
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const doc = await task.promise;
  const page = await doc.getPage(number);
  const view = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  const found = items.flatMap((i) => {
    if (!("str" in i) || !i.str.trim()) return [];
    const [x, y] = view.convertToViewportPoint(i.transform[4], i.transform[5]);
    return [{ text: i.str, x: x / view.width, y: y / view.height }];
  });
  const result = { found, pages: doc.numPages, widgets: (await page.getAnnotations()).filter((a) => a.annotationType === pdfjs.AnnotationType.WIDGET).length };
  await task.destroy();
  return result;
}

const values = { case_number: "26-0412", vin: "1HGCM82633A004352", storage_reason: "evidence", tow_rotation: "Rotation B", inventory_completed: true, keys_with_vehicle: false, officer_signature: "J. Kim", damage_description: "Scrape on the left door.\nCracked mirror." };
const inside = (t: { x: number; y: number }, b: { x: number; y: number; w: number; h: number }) => t.x >= b.x - 0.002 && t.x <= b.x + b.w && t.y >= b.y && t.y <= b.y + b.h;

describe("filling in a form", () => {
  it("puts every answer in its own cell", async () => {
    const fields = await fieldsOf(sample());
    const option = fields.find((f) => f.key === "tow_rotation")!.options.find((o) => o.label === "Rotation B")!;
    const filled = await fillForm({ blank: { pdf: sample() }, fields, values: { ...values, tow_rotation: option.value }, title: "T", footer: "Training copy" });
    const { found, pages, widgets } = await textOf(filled, 1);
    expect(pages).toBe(1);
    expect(widgets).toBe(0);
    for (const [key, text] of [["case_number", "26-0412"], ["vin", "1HGCM82633A004352"], ["tow_rotation", "Rotation B"], ["officer_signature", "J. Kim"], ["damage_description", "Scrape on the left door."], ["damage_description", "Cracked mirror."]]) {
      const at = found.find((t) => t.text === text);
      expect(at, text).toBeDefined();
      expect(inside(at!, fields.find((f) => f.key === key)!), `${text} at ${at!.x},${at!.y}`).toBe(true);
    }
    const marks = found.filter((t) => t.text === "X");
    expect(marks).toHaveLength(2);
    const evidence = fields.find((f) => f.key === "storage_reason")!.options.find((o) => o.value === "evidence")!.box!;
    expect(marks.some((m) => inside(m, evidence))).toBe(true);
    expect(marks.some((m) => inside(m, fields.find((f) => f.key === "inventory_completed")!))).toBe(true);
    expect(found.some((t) => t.text === "Training copy" && t.y > 0.95)).toBe(true);
  });

  it.each([0, 90, 180, 270])("finds the cell on a page that's turned by %i degrees and cropped", async (turn) => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 700]);
    page.setRotation(degrees(turn));
    page.setCropBox(50, 40, 300, 600);
    const cell = { key: "a", label: "A", field_type: "text" as const, options: [], font_size: null, page: 1, x: 0.6, y: 0.2, w: 0.3, h: 0.04 };
    const filled = await fillForm({ blank: { pdf: await doc.save() }, fields: [cell, { ...cell, key: "b", field_type: "checkbox", x: 0.1, y: 0.8, w: 0.04, h: 0.04 }], values: { a: "26-0412", b: true }, title: "T", footer: "F" });
    const { found } = await textOf(filled, 1);
    expect(inside(found.find((t) => t.text === "26-0412")!, cell)).toBe(true);
    expect(inside(found.find((t) => t.text === "X")!, { x: 0.1, y: 0.8, w: 0.04, h: 0.045 })).toBe(true);
  });

  it("prints what doesn't fit in full at the end", async () => {
    const fields = await fieldsOf(sample());
    const long = `${"The trunk held a spare tire, a jack and a blue bag. ".repeat(150)}The end.`;
    const filled = await fillForm({ blank: { pdf: sample() }, fields, values: { property_inventory: long, case_number: "A very long case number ".repeat(12) }, title: "T", footer: "F" });
    const first = await textOf(filled, 1);
    expect(first.pages).toBe(3);
    expect(first.found.map((t) => t.text).filter((t) => t.includes("full"))).toEqual(["(in full at the end)"]);
    const rest = [await textOf(filled, 2), await textOf(filled, 3)].flatMap((p) => p.found.map((t) => t.text)).join(" ");
    expect(rest).toContain("The end.");
    expect(rest.match(/blue bag/g)).toHaveLength(150);
  });

  it("works on a picture of a form", async () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9CgLyFwAAAABJRU5ErkJggg==", "base64");
    const field = { key: "a", label: "A", field_type: "text" as const, options: [], font_size: null, page: 1, x: 0.1, y: 0.5, w: 0.5, h: 0.05 };
    const filled = await fillForm({ blank: { images: [{ bytes: new Uint8Array(png), type: "png" }] }, fields: [field], values: { a: "Hello" }, title: "T", footer: "F" });
    const { found } = await textOf(filled, 1);
    expect(inside(found.find((t) => t.text === "Hello")!, field)).toBe(true);
  });
});

describe("places and words", () => {
  it("turns the corners of a page the way viewers do", () => {
    const frame = (rotation: number): Frame => ({ x: 10, y: 20, width: 100, height: 200, rotation });
    // Where the page's own top left corner, (10, 220), is shown.
    expect(toPdf(frame(0), 0, 0)).toEqual({ x: 10, y: 220 });
    expect(toPdf(frame(90), 200, 0)).toEqual({ x: 10, y: 220 });
    expect(toPdf(frame(180), 100, 200)).toEqual({ x: 10, y: 220 });
    expect(toPdf(frame(270), 0, 100)).toEqual({ x: 10, y: 220 });
    expect(shownSize(frame(90))).toEqual({ width: 200, height: 100 });
  });

  it("keeps what the font can print", () => {
    const known = new Set([..."abcdefghijklmnopqrstuvwxyzé -"].map((c) => c.codePointAt(0)!));
    expect(printable("café\tő\r\n→", known)).toBe("café  o\n?");
  });

  it("wraps at words, and cuts ones that are too long", () => {
    const wide = (s: string) => s.length;
    expect(wrap("one two three", 7, wide)).toEqual(["one two", "three"]);
    expect(wrap("abcdefghij x", 4, wide)).toEqual(["abcd", "efgh", "ij x"]);
    expect(wrap("a\n\nb", 4, wide)).toEqual(["a", "", "b"]);
  });
});
