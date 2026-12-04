// Writes a trainee's answers onto the blank form, at the places of its cells, as a PDF to print or keep. Pure:
// it's given the form and gives back a file.

import { PDFDocument, PDFName, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Box, FormField } from "@/lib/library/types";

export type BlankForm = { pdf: Uint8Array } | { /** One per page, upright. */ images: { bytes: Uint8Array; type: "png" | "jpg" }[] };
type FillField = Pick<FormField, "key" | "label" | "field_type" | "options" | "font_size" | "page" | "x" | "y" | "w" | "h">;
export type FillInput = { blank: BlankForm; fields: FillField[]; values: Record<string, string | boolean>; title: string; /** Printed at the bottom of every page. */ footer: string };

const LETTER = { width: 612, height: 792 };
const MIN_SIZE = 5;
const LINE = 1.18;
const INK = rgb(0.05, 0.12, 0.45);
const GRAY = rgb(0.45, 0.45, 0.45);

// ---------------------------------------------------------------------------------------------
// Places
// ---------------------------------------------------------------------------------------------
/** A page's visible part in PDF units, and how far it's turned when it's shown. */
export type Frame = { x: number; y: number; width: number; height: number; rotation: number };

/** The size of the page as people see it. */
export const shownSize = (f: Frame) => (f.rotation % 180 === 0 ? { width: f.width, height: f.height } : { width: f.height, height: f.width });

/** A point on the page as it's shown, measured from its top left, in the PDF's own coordinates. */
export function toPdf(f: Frame, left: number, top: number): { x: number; y: number } {
  switch (f.rotation) {
    case 90:
      return { x: f.x + top, y: f.y + left };
    case 180:
      return { x: f.x + f.width - left, y: f.y + top };
    case 270:
      return { x: f.x + f.width - top, y: f.y + f.height - left };
    default:
      return { x: f.x + left, y: f.y + f.height - top };
  }
}

function frameOf(page: PDFPage): Frame {
  const box = page.getCropBox();
  return { ...box, rotation: ((page.getRotation().angle % 360) + 360) % 360 };
}

// ---------------------------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------------------------
/** The PDF's built-in fonts only have Western letters. Accents they lack are dropped, and the rest become "?". */
export function printable(text: string, known: ReadonlySet<number>): string {
  const has = (c: string) => known.has(c.codePointAt(0)!);
  return [...text.normalize("NFC").replace(/\r\n?/g, "\n").replace(/\t/g, "  ")]
    .map((c) => (c === "\n" || has(c) ? c : ([...c.normalize("NFKD")].filter(has).join("") || "?")))
    .join("");
}

/** Breaks a text into lines that fit a width. `measure` gives the width of a piece of text. */
export function wrap(text: string, width: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (let word of paragraph.split(/ +/)) {
      if (line && measure(`${line} ${word}`) <= width) {
        line = `${line} ${word}`;
        continue;
      }
      if (line) lines.push(line);
      // A word that's wider than the cell is cut.
      while (word.length > 1 && measure(word) > width) {
        let fits = word.length - 1;
        while (fits > 1 && measure(word.slice(0, fits)) > width) fits--;
        lines.push(word.slice(0, fits));
        word = word.slice(fits);
      }
      line = word;
    }
    lines.push(line);
  }
  return lines;
}

// ---------------------------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------------------------
async function open(blank: BlankForm): Promise<PDFDocument> {
  if ("images" in blank) {
    const doc = await PDFDocument.create();
    for (const i of blank.images) {
      const image = i.type === "png" ? await doc.embedPng(i.bytes) : await doc.embedJpg(i.bytes);
      const page = doc.addPage([LETTER.width, (LETTER.width * image.height) / image.width]);
      page.drawImage(image, { x: 0, y: 0, ...page.getSize() });
    }
    return doc;
  }
  const doc = await PDFDocument.load(blank.pdf);
  try {
    // The form's own empty fields lie on top of the page and would cover what's written.
    const form = doc.getForm();
    if (form.hasXFA()) form.deleteXFA();
    form.flatten({ updateFieldAppearances: false });
  } catch {
    doc.catalog.delete(PDFName.of("AcroForm"));
    for (const page of doc.getPages()) page.node.delete(PDFName.of("Annots"));
  }
  return doc;
}

type Pen = { page: PDFPage; frame: Frame };
const write = ({ page, frame }: Pen, text: string, left: number, baseline: number, size: number, font: PDFFont, color = INK) =>
  page.drawText(text, { ...toPdf(frame, left, baseline), size, font, color, rotate: degrees(frame.rotation) });

const place = (box: Pick<Box, "x" | "y" | "w" | "h">, size: { width: number; height: number }) => ({ left: box.x * size.width, top: box.y * size.height, width: box.w * size.width, height: box.h * size.height });

/** Fills in a form. Anything too long for its cell is cut there and printed in full at the end. */
export async function fillForm({ blank, fields, values, title, footer }: FillInput): Promise<Uint8Array> {
  const doc = await open(blank);
  doc.setTitle(title);
  const [plain, bold, script] = await Promise.all([StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.TimesRomanItalic].map((f) => doc.embedFont(f)));
  const known = new Set(plain.getCharacterSet());
  const pens = doc.getPages().map((page): Pen => ({ page, frame: frameOf(page) }));
  const tooLong: { label: string; text: string }[] = [];

  for (const field of fields) {
    const pen = pens[field.page - 1];
    const value = values[field.key];
    if (!pen || value === undefined || value === "" || value === false) continue;
    const shown = shownSize(pen.frame);

    if (field.field_type === "checkbox" || field.field_type === "radio") {
      const box = field.field_type === "checkbox" ? field : field.options.find((o) => o.value === value)?.box;
      if (!box) continue;
      const at = place(box, shown);
      const size = Math.min(at.width, at.height) * 1.1;
      write(pen, "X", at.left + (at.width - bold.widthOfTextAtSize("X", size)) / 2, at.top + at.height / 2 + size * 0.36, size, bold);
      continue;
    }

    const raw = field.field_type === "select" ? field.options.find((o) => o.value === value)?.label || String(value) : String(value);
    const text = printable(raw, known).trim();
    if (!text) continue;
    const font = field.field_type === "signature" || field.field_type === "initials" ? script : plain;
    const at = place(field, shown);
    const pad = Math.min(2, at.width * 0.05);
    const room = at.width - pad * 2;
    const wanted = field.font_size ? (field.font_size * shown.width) / LETTER.width : field.field_type === "multiline" ? Math.min(at.height * 0.32, shown.width * 0.015) : at.height * 0.62;
    let size = Math.max(MIN_SIZE, Math.min(wanted, 20));

    if (field.field_type !== "multiline") {
      const line = text.replace(/\s*\n\s*/g, " ");
      while (size > MIN_SIZE && font.widthOfTextAtSize(line, size) > room) size = Math.max(MIN_SIZE, size - 0.25);
      let part = line;
      while (part.length > 1 && font.widthOfTextAtSize(part === line ? part : `${part}...`, size) > room) part = part.slice(0, -1);
      if (part !== line) tooLong.push({ label: field.label, text });
      write(pen, part === line ? line : `${part}...`, at.left + pad, at.top + at.height / 2 + size * 0.35, size, font);
      continue;
    }

    const lay = () => wrap(text, room, (s) => font.widthOfTextAtSize(s, size));
    let lines = lay();
    while (size > MIN_SIZE && lines.length * size * LINE > at.height) {
      size = Math.max(MIN_SIZE, size - 0.25);
      lines = lay();
    }
    const fit = Math.max(1, Math.floor(at.height / (size * LINE)));
    if (lines.length > fit) {
      tooLong.push({ label: field.label, text });
      lines = [...lines.slice(0, fit - 1), "(in full at the end)"];
    }
    lines.forEach((line, i) => line && write(pen, line, at.left + pad, at.top + size * (0.95 + i * LINE), size, font));
  }

  if (tooLong.length) pens.push(...continued(doc, tooLong, plain, bold));
  const note = printable(footer, known);
  for (const pen of pens) {
    const { width, height } = shownSize(pen.frame);
    const size = 6.5;
    write(pen, note, Math.max(8, (width - plain.widthOfTextAtSize(note, size)) / 2), height - 8, size, plain, GRAY);
  }
  return doc.save();
}

/** Pages at the end for answers that didn't fit. */
function continued(doc: PDFDocument, answers: { label: string; text: string }[], plain: PDFFont, bold: PDFFont): Pen[] {
  const margin = 54;
  const size = 10;
  const step = size * 1.35;
  const pens: Pen[] = [];
  let top = Infinity;
  const line = (text: string, font: PDFFont) => {
    if (top > LETTER.height - margin) {
      const page = doc.addPage([LETTER.width, LETTER.height]);
      pens.push({ page, frame: frameOf(page) });
      top = margin + size;
    }
    if (text) write(pens.at(-1)!, text, margin, top, size, font);
    top += step;
  };
  const known = new Set(plain.getCharacterSet());
  for (const a of answers) {
    for (const t of wrap(printable(a.label, known), LETTER.width - margin * 2, (s) => bold.widthOfTextAtSize(s, size))) line(t, bold);
    for (const t of wrap(a.text, LETTER.width - margin * 2, (s) => plain.widthOfTextAtSize(s, size))) line(t, plain);
    line("", plain);
  }
  return pens;
}
