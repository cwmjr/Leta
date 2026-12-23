// Reads the text out of an uploaded document (PDF, Word .docx or plain text) on the server.

import type { PageText } from "./chunk";

export type ExtractedText = { pages: PageText[]; pageCount: number | null };

export class ExtractionError extends Error {
  readonly name = "ExtractionError";
}

/** What to say when reading a file fails for a reason that isn't the file, so nobody uploads it again for nothing. */
export const READ_FAILED =
  "Something went wrong on our side while reading this file, so you don't need to upload it again. Retry in a few minutes, and if it still fails, tell your platform administrator.";

/** Fewer characters than this per page means the PDF is a scan with no text layer. */
const MIN_CHARS_PER_PAGE = 40;

type PdfTextItem = { str: string; transform: number[]; width: number; height: number; hasEOL: boolean };

/** A gap wider than this many letter heights separates columns, not words. */
const COLUMN_GAP = 2;

/**
 * One page's text, with line breaks where pdf.js moves to a new line. Its end-of-line mark is only believed when what
 * comes next isn't further along the same line: on scanned pages every word has one.
 */
export function textFromPdfItems(items: PdfTextItem[]): string {
  let text = "";
  let lastY: number | null = null;
  let lastRight: number | null = null;
  let marked = false;
  for (const item of items) {
    if (item.str === "") {
      marked ||= item.hasEOL;
      continue;
    }
    const x = item.transform[4];
    const y = item.transform[5];
    const size = Math.abs(item.height) || Math.abs(item.transform[3]) || 10;
    const sameLine = lastY !== null && lastRight !== null && Math.abs(y - lastY) <= size * 0.5;
    const gap = lastRight === null ? 0 : x - lastRight;
    const continues = sameLine && gap > -size * 0.5 && gap < size * COLUMN_GAP;
    if (lastY !== null && (!sameLine || (marked && !continues))) {
      if (!text.endsWith("\n")) text += "\n";
    } else if (lastRight !== null && (marked || gap > size * 0.2) && !text.endsWith(" ") && !text.endsWith("\n") && !item.str.startsWith(" ")) {
      // A visible gap on the same line is a space the PDF didn't write out.
      text += " ";
    }
    text += item.str;
    marked = item.hasEOL;
    lastY = y;
    lastRight = x + item.width;
  }
  return marked ? `${text}\n` : text;
}

async function extractPdf(data: Uint8Array, firstPages?: number): Promise<ExtractedText> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data, verbosity: 0, disableFontFace: true, useSystemFonts: false });
  try {
    const doc = await task.promise;
    const pages: PageText[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, firstPages ?? doc.numPages); n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const items = content.items.filter((i) => "str" in i) as PdfTextItem[];
      pages.push({ page: n, text: textFromPdfItems(items) });
      page.cleanup();
    }
    const chars = pages.reduce((sum, p) => sum + p.text.trim().length, 0);
    // A cover can be a picture, so only a whole file is judged to be a scan.
    if (!firstPages && chars < Math.max(1, doc.numPages) * MIN_CHARS_PER_PAGE) {
      throw new ExtractionError(
        "This PDF has little or no selectable text, so it's probably a scan. Upload a PDF exported from the original document (File › Save as PDF), or a Word file.",
      );
    }
    return { pages, pageCount: doc.numPages };
  } catch (error) {
    // These two are about the file itself, so they say what to do about it.
    const name = error instanceof Error ? error.name : "";
    if (name === "PasswordException") throw new ExtractionError("This PDF is locked with a password. Save a copy without one and upload that.");
    if (name === "InvalidPDFException") throw new ExtractionError("This PDF is damaged and can't be opened. Export it again and upload the new copy.");
    throw error;
  } finally {
    await task.destroy();
  }
}

async function extractDocx(data: Uint8Array): Promise<ExtractedText> {
  const mammoth = await import("mammoth");
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(data) });
  return { pages: [{ page: null, text: value }], pageCount: null };
}

/** Reads a file's text. `firstPages` stops a PDF there, to see what a long one is without reading it all. */
export async function extractText(data: Uint8Array, mimeType: string, { firstPages }: { firstPages?: number } = {}): Promise<ExtractedText> {
  let result: ExtractedText;
  if (mimeType === "application/pdf") result = await extractPdf(data, firstPages);
  else if (mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") result = await extractDocx(data);
  else if (mimeType === "text/plain") result = { pages: [{ page: null, text: new TextDecoder("utf-8").decode(data) }], pageCount: null };
  else throw new ExtractionError("Elassan can read PDF, Word (.docx) and plain-text documents.");

  if (!firstPages && !result.pages.some((p) => p.text.trim())) throw new ExtractionError("This document has no text to read.");
  return result;
}
