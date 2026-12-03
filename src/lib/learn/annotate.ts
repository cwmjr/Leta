// Finds the words each note is about in a worked example. Pure.

type Note = { id: string; quote: string; note: string };
export type NumberedNote = Note & { number: number };
export type AnnotatedPart = { text: string; note: NumberedNote | null };

/**
 * Splits a text at its notes' quotes, numbered in the order they appear. A note whose words aren't in
 * the text, or overlap an earlier note's, is still listed, after the others, without a mark.
 */
export function annotate(text: string, notes: Note[]): { parts: AnnotatedPart[]; notes: NumberedNote[] } {
  const found: { start: number; end: number; note: Note }[] = [];
  const unplaced: Note[] = [];
  for (const note of notes) {
    let start = note.quote ? text.indexOf(note.quote) : -1;
    const taken = (at: number) => found.some((f) => at < f.end && at + note.quote.length > f.start);
    while (start >= 0 && taken(start)) start = text.indexOf(note.quote, start + 1);
    if (start >= 0) found.push({ start, end: start + note.quote.length, note });
    else unplaced.push(note);
  }
  found.sort((a, b) => a.start - b.start);

  const parts: AnnotatedPart[] = [];
  const numbered: NumberedNote[] = [];
  let at = 0;
  for (const f of found) {
    const note = { ...f.note, number: numbered.length + 1 };
    numbered.push(note);
    if (f.start > at) parts.push({ text: text.slice(at, f.start), note: null });
    parts.push({ text: text.slice(f.start, f.end), note });
    at = f.end;
  }
  if (at < text.length) parts.push({ text: text.slice(at), note: null });
  for (const note of unplaced) numbered.push({ ...note, number: numbered.length + 1 });
  return { parts, notes: numbered };
}
