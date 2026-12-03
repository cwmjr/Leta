import { reflow } from "@/lib/law/reflow";
import { cn } from "@/lib/utils";

/** How deep a line sits: (1) is 0, (a) is 1, (i) is 2, (A) is 3. */
function indent(line: string, previous: number): number {
  const m = /^\(([0-9]+(?:\.[0-9]+)?|[a-z]+|[A-Z]+)\)/.exec(line);
  if (!m) return previous;
  if (/^\d/.test(m[1])) return 0;
  if (/^[A-Z]/.test(m[1])) return 3;
  // "(i)" follows either "(h)" or an "(a)": treat roman numerals as the deeper level.
  return /^[ivx]+$/.test(m[1]) && previous >= 1 ? 2 : 1;
}

const PADDING = ["pl-0", "pl-6", "pl-12", "pl-16"];

/** A section's text with its subsections indented. */
export function LawText({ body, className }: { body: string; className?: string }) {
  const lines: { text: string; level: number }[] = [];
  let level = 0;
  for (const text of body.split("\n")) {
    if (text.trim()) {
      level = indent(text, level);
      lines.push({ text, level });
    }
  }
  return (
    <div className={cn("space-y-2 text-sm leading-relaxed", className)}>
      {lines.map((line, i) => (
        <p key={i} className={PADDING[line.level]}>
          {line.text}
        </p>
      ))}
    </div>
  );
}

/** An opinion's text in paragraphs, without the printed page's line breaks. */
export function OpinionText({ text }: { text: string }) {
  return (
    <div className="max-w-3xl space-y-4 text-sm leading-relaxed">
      {reflow(text).map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </div>
  );
}
