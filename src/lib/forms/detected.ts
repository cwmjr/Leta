// What the vision model returns when it reads a page image of a blank form, and how that becomes
// Elassan form fields. Pure, so it can be unit-tested without calling a model.

import { z } from "zod";
import { DEFAULT_GRADING, type Box, type FieldOption, type FormField, type FormFieldType } from "@/lib/library/types";
import { toFieldKey, uniqueKey } from "./field-key";
import { boundingBox, clampBox, readingOrder } from "./geometry";

const pixelBox = z.object({
  x: z.number().describe("Left edge of the writing area, in image pixels from the left"),
  y: z.number().describe("Top edge of the writing area, in image pixels from the top"),
  width: z.number().describe("Width in pixels"),
  height: z.number().describe("Height in pixels"),
});

export const DETECTABLE_TYPES = [
  "text",
  "multiline",
  "number",
  "date",
  "time",
  "datetime",
  "checkbox",
  "radio",
  "signature",
  "initials",
] as const satisfies readonly FormFieldType[];

export const detectedFieldSchema = z.object({
  label: z.string().describe("The printed caption for this cell, in the form's own words, in sentence case"),
  type: z.enum(DETECTABLE_TYPES),
  box: pixelBox.describe("Where the answer is written or marked. For a radio group, the area around all its choices"),
  choices: z
    .array(z.object({ label: z.string(), box: pixelBox.describe("The small box or circle to mark for this choice") }))
    .describe("Only for radio groups: each printed choice and the box to mark for it. Empty otherwise"),
  required: z.boolean().describe("True only if the form marks the cell as required (for example with an asterisk)"),
});

export const pageDetectionSchema = z.object({
  fields: z.array(detectedFieldSchema).describe("Every fillable cell on the page, top to bottom"),
});

export type DetectedField = z.infer<typeof detectedFieldSchema>;
export type PixelBox = z.infer<typeof pixelBox>;

/** A page the model read: the image size it saw, and what it found. */
export type DetectedPage = { page: number; imageWidth: number; imageHeight: number; fields: DetectedField[] };

function toBox(page: number, px: PixelBox, width: number, height: number): Box | null {
  if (![px.x, px.y, px.width, px.height].every(Number.isFinite) || px.width <= 0 || px.height <= 0) return null;
  // Throw away boxes that are mostly off the image; clamp the rest onto the page.
  const visibleW = Math.min(px.x + px.width, width) - Math.max(px.x, 0);
  const visibleH = Math.min(px.y + px.height, height) - Math.max(px.y, 0);
  if (visibleW < px.width / 2 || visibleH < px.height / 2) return null;
  const x = Math.max(0, px.x);
  const y = Math.max(0, px.y);
  return clampBox({ page, x: x / width, y: y / height, w: (Math.min(px.x + px.width, width) - x) / width, h: (Math.min(px.y + px.height, height) - y) / height });
}

/** Overlap of two boxes as a share of their union (0 = apart, 1 = identical). */
export function iou(a: Box, b: Box): number {
  if (a.page !== b.page) return 0;
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / (a.w * a.h + b.w * b.h - inter);
}

/**
 * Turns what the model found on each page into form fields: page-fraction boxes, unique keys,
 * radio groups with a box per choice, default grading, and tab order in reading order. Drops
 * boxes that fall off the page and near-duplicates of a box already kept.
 */
export function fieldsFromDetection(pages: DetectedPage[]): FormField[] {
  const out: FormField[] = [];
  const taken = new Set<string>();

  for (const p of pages) {
    for (const d of p.fields) {
      const label = d.label.replace(/\s+/g, " ").trim().slice(0, 200) || "Field";
      let type: FormFieldType = d.type;
      let options: FieldOption[] = [];
      let box = toBox(p.page, d.box, p.imageWidth, p.imageHeight);

      if (type === "radio") {
        const choices = d.choices
          .map((c, i) => ({ label: c.label.trim().slice(0, 200), box: toBox(p.page, c.box, p.imageWidth, p.imageHeight), i }))
          .filter((c): c is { label: string; box: Box; i: number } => c.box !== null);
        if (choices.length >= 2) {
          const values = new Set<string>();
          options = choices.map((c) => {
            const value = uniqueKey(toFieldKey(c.label || `option ${c.i + 1}`), values);
            values.add(value);
            return { value, label: c.label || `Option ${c.i + 1}`, box: c.box };
          });
          box = boundingBox(choices.map((c) => c.box));
        } else if (choices.length === 1) {
          // One printed choice is really a checkbox.
          type = "checkbox";
          box = choices[0].box;
        } else {
          type = "text";
        }
      }
      if (type === "checkbox") options = [{ value: "Yes", label: "Checked" }];
      if (!box) continue;
      if (out.some((f) => iou(f, box) > 0.8)) continue;

      const key = uniqueKey(toFieldKey(label), taken);
      taken.add(key);
      out.push({
        ...clampBox(box),
        key,
        label,
        field_type: type,
        options,
        font_size: null,
        max_length: null,
        tab_order: 0,
        required: d.required,
        guidance: "",
        grading_method: DEFAULT_GRADING[type],
        points: type === "signature" || type === "initials" ? 0 : 1,
      });
    }
  }
  return readingOrder(out).map((f, i) => ({ ...f, tab_order: i }));
}

/**
 * Size to send a page image at: small enough that the model sees it without resizing it again
 * (about 1.15 megapixels and 1568 pixels on the long side), so its pixel coordinates match ours.
 */
export function visionImageSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, 1568 / Math.max(width, height), Math.sqrt(1_150_000 / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

export type MatchReport = { matched: number; expected: number; found: number; meanIou: number; typeAgreement: number };

/** How well detected fields line up with known fields (for evaluating models on sample forms). */
export function compareLayouts(expected: FormField[], found: FormField[], minIou = 0.3): MatchReport {
  const used = new Set<number>();
  let matched = 0;
  let iouSum = 0;
  let sameType = 0;
  for (const e of expected) {
    let best = -1;
    let bestIou = minIou;
    found.forEach((f, i) => {
      if (used.has(i)) return;
      const score = iou(e, f);
      if (score > bestIou) {
        best = i;
        bestIou = score;
      }
    });
    if (best >= 0) {
      used.add(best);
      matched++;
      iouSum += bestIou;
      if (found[best].field_type === e.field_type) sameType++;
    }
  }
  return {
    matched,
    expected: expected.length,
    found: found.length,
    meanIou: matched ? iouSum / matched : 0,
    typeAgreement: matched ? sameType / matched : 0,
  };
}
