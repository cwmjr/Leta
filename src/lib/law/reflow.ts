// Text read from a PDF keeps the line breaks of the printed page. This puts the sentences back
// together while keeping real paragraphs and subsections apart. Pure, so it can be unit-tested.

/** Lines that start a subsection or list item: "(1)", "(a)", "(iv)", "A.", "12.", "•". */
const STARTS_ITEM = /^(?:\([0-9A-Za-z.]{1,6}\)|[A-Z]\.\s|\d{1,3}\.\s|[•▪–—-]\s)/;

/** Longer than a printed line: the file has one paragraph per line, so there's nothing to rejoin. */
const PRINTED_LINE_CHARS = 160;

/**
 * Paragraphs of a text. A wrapped line joins the one before it, unless it starts a subsection or the
 * line before ended a sentence well short of the margin (the end of a paragraph).
 */
export function reflow(text: string): string[] {
  const lines = text.split("\n").map((l) => l.trim());
  const longest = lines.reduce((n, l) => Math.max(n, l.length), 0);
  if (longest > PRINTED_LINE_CHARS) return lines.filter(Boolean);

  const out: string[] = [];
  let previous = ""; // the last line with text
  let afterBlank = false;
  for (const line of lines) {
    if (line) {
      // A page break leaves a blank line in the middle of a sentence, so that alone doesn't count.
      const newBlock = afterBlank && !(/^[a-z]/.test(line) && !/[.;:!?]["”’)]?$/.test(previous));
      const endedParagraph = /[.;:!?]["”’)]?$/.test(previous) && previous.length < longest * 0.75;
      if (!previous || newBlock || STARTS_ITEM.test(line) || endedParagraph) out.push(line);
      else if (/[A-Za-z]-$/.test(previous) && /^[a-z]/.test(line)) out[out.length - 1] += line;
      else out[out.length - 1] += ` ${line}`;
      previous = line;
    }
    afterBlank = !line;
  }
  return out;
}
