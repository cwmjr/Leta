// Splits a long manual into parts AI can read one at a time, each in a request of its own. Pure.

export type PartChunk = { ordinal: number; heading: string; content: string; page_from: number | null };
/** A run of a document's sections, by ordinal, both ends included. */
export type Part = { from: number; to: number; chars: number; pageFrom: number | null; pageTo: number | null };

/**
 * About 17,000 tokens. Measured on a real 1,600-page manual: given three times this, Claude Haiku 5.5 skipped whole
 * subjects (nothing on line-ups or informants); at this size it found what Opus did, for a small part of the cost.
 */
export const PART_CHARS = 50_000;
/** A part may end this early to end where a chapter does. */
const EARLIEST = 0.6;

/** "CHAPTER: 1.2", "Policy 4.12", "GO 226", but not the top of a later page ("CHAPTER: 1.2 Page 3 of 11"). */
export function startsChapter(content: string): boolean {
  const top = content.slice(0, 160).replace(/\s+/g, " ");
  if (!/^(?:[^.;]{0,80}\bmanual )?(?:chapter|title|policy|procedure|general order|special order|g\.?o\.?|s\.?o\.?)\s*(?:no\.?|number|[:#])?\s*\d/i.test(top)) return false;
  const page = /\bpage (\d+)(?: of \d+)?/i.exec(top);
  return !page || page[1] === "1";
}

/** Whole when it's short enough. Otherwise parts that end where a chapter does if one is near, or else a heading. */
export function splitParts(chunks: PartChunk[], limit = PART_CHARS): Part[] {
  const parts: Part[] = [];
  let start = 0;
  while (start < chunks.length) {
    let end = start;
    let chars = 0;
    let chapter = -1;
    let heading = -1;
    while (end < chunks.length && (end === start || chars + chunks[end].content.length <= limit)) {
      if (end > start && chars >= limit * EARLIEST) {
        if (startsChapter(chunks[end].content)) chapter = end;
        else if (chunks[end].heading !== chunks[end - 1].heading) heading = end;
      }
      chars += chunks[end].content.length;
      end++;
    }
    if (end < chunks.length) end = startsChapter(chunks[end].content) ? end : chapter > 0 ? chapter : heading > 0 ? heading : end;
    const part = chunks.slice(start, end);
    parts.push({
      from: part[0].ordinal,
      to: part[part.length - 1].ordinal,
      chars: part.reduce((n, c) => n + c.content.length, 0),
      pageFrom: part.find((c) => c.page_from !== null)?.page_from ?? null,
      pageTo: part.findLast((c) => c.page_from !== null)?.page_from ?? null,
    });
    start = end;
  }
  return parts;
}

const OUTLINE_CHARS = 60_000;

/** A long manual's table of contents, from where its chapters start, or its headings when it has no chapters. */
export function outline(chunks: PartChunk[]): string {
  const line = (t: string) => t.replace(/\s+/g, " ").trim();
  const chapters = chunks.filter((c) => startsChapter(c.content)).map((c) => line(c.content.slice(0, 200)));
  const lines = chapters.length >= 5 ? chapters : [...new Set(chunks.map((c) => line(c.heading)).filter(Boolean))];
  return lines.join("\n").slice(0, OUTLINE_CHARS);
}
