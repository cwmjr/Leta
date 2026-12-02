// Field boxes are stored as fractions of the page (0–1), so they line up at any zoom level and
// on any screen. These helpers convert, clamp and arrange them.

import type { Box } from "@/lib/library/types";

export const MIN_SIZE = 0.004;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Keeps a box on its page and at least MIN_SIZE wide and tall. */
export function clampBox<T extends Box>(box: T): T {
  const w = Math.min(1, Math.max(MIN_SIZE, box.w));
  const h = Math.min(1, Math.max(MIN_SIZE, box.h));
  const x = Math.min(1 - w, clamp01(box.x));
  const y = Math.min(1 - h, clamp01(box.y));
  return { ...box, x: round(x), y: round(y), w: round(w), h: round(h) };
}

/** Normalized box -> pixels on a page rendered at the given size. */
export function toPixels(box: Box, pageWidth: number, pageHeight: number) {
  return { left: box.x * pageWidth, top: box.y * pageHeight, width: box.w * pageWidth, height: box.h * pageHeight };
}

/** Pixels on a page rendered at the given size -> normalized box. */
export function fromPixels(
  px: { left: number; top: number; width: number; height: number },
  pageWidth: number,
  pageHeight: number,
  page: number,
): Box {
  return clampBox({ page, x: px.left / pageWidth, y: px.top / pageHeight, w: px.width / pageWidth, h: px.height / pageHeight });
}

/** A box from two opposite corners given in page fractions (e.g. a drag from one corner to another). */
export function boxFromCorners(page: number, x1: number, y1: number, x2: number, y2: number): Box {
  return clampBox({ page, x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) });
}

/** The smallest box containing every given box. All boxes must be on the same page. */
export function boundingBox(boxes: Box[]): Box {
  if (boxes.length === 0) throw new Error("boundingBox needs at least one box");
  const x1 = Math.min(...boxes.map((b) => b.x));
  const y1 = Math.min(...boxes.map((b) => b.y));
  const x2 = Math.max(...boxes.map((b) => b.x + b.w));
  const y2 = Math.max(...boxes.map((b) => b.y + b.h));
  return { page: boxes[0].page, x: round(x1), y: round(y1), w: round(x2 - x1), h: round(y2 - y1) };
}

/**
 * Reading order for tab order: page by page, then rows top to bottom, then left to right. Boxes
 * whose vertical centres are within `rowTolerance` of each other count as one row, so cells on
 * the same printed line keep left-to-right order even if they are a pixel or two apart.
 */
export function readingOrder<T extends Box>(boxes: T[], rowTolerance = 0.008): T[] {
  const byPage = [...boxes].sort((a, b) => a.page - b.page || a.y + a.h / 2 - (b.y + b.h / 2));
  const rows: T[][] = [];
  for (const box of byPage) {
    const centre = box.y + box.h / 2;
    const row = rows.at(-1);
    const rowCentre = row ? row[0].y + row[0].h / 2 : NaN;
    if (row && row[0].page === box.page && Math.abs(centre - rowCentre) <= rowTolerance) row.push(box);
    else rows.push([box]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}

/** Font size (CSS px) that fits a single-line box at the given rendered page height. */
export function autoFontSize(box: Box, renderedPageHeight: number) {
  return Math.max(8, Math.min(28, box.h * renderedPageHeight * 0.62));
}
