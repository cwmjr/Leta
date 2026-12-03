// How the tutor cites. Each passage a tool returns carries a short ref ("law:3f2a9c1b"). The model
// writes [[law:3f2a9c1b]] after a sentence, and the page turns that into a link to the passage. A ref
// that no tool returned in the conversation is shown as unsupported, so a made-up citation can't
// pass for a real one. Pure, so it can be unit-tested and used in the browser.

export type SourceKind = "law" | "case" | "policy";

export type TutorSource = {
  ref: string;
  kind: SourceKind;
  /** The section's, case's or document passage's id. */
  id: string;
  /** "Utah Code § 76-5-102", "Terry v. Ohio, 392 U.S. 1 (1968)", "Policy Manual, p. 12" */
  label: string;
  title: string;
  text: string;
  /** True when `text` is only part of the source. */
  partial: boolean;
  in_training: boolean;
  /** Things the answer has to mention, such as "Overruled" or "No longer in the code". */
  warnings: string[];
};

/** What every tutor tool returns. */
export type TutorToolOutput = { sources: TutorSource[]; note?: string };

export const makeRef = (kind: SourceKind, id: string) => `${kind}:${id.slice(0, 8).toLowerCase()}`;

const REF = /^(law|case|policy):([0-9a-f]{8})$/;

export function parseRef(ref: string): { kind: SourceKind; prefix: string } | null {
  const m = REF.exec(ref.trim().replace(/^\[+|\]+$/g, "").toLowerCase());
  return m ? { kind: m[1] as SourceKind, prefix: m[2] } : null;
}

/** The lowest and highest ids a ref can stand for, to look its source up by. */
export const refRange = (prefix: string): [string, string] => [`${prefix}-0000-0000-0000-000000000000`, `${prefix}-ffff-ffff-ffff-ffffffffffff`];

const MARKER = /\[\[\s*((?:law|case|policy):[0-9a-f]{8}(?:\s*[,;]\s*(?:law|case|policy):[0-9a-f]{8})*)\s*\]\]/gi;
/** Drops citations of anything that isn't in `known`, and says which. An empty set removes them all. */
export function keepCitations(text: string, known: ReadonlySet<string>): { text: string; dropped: string[] } {
  const dropped: string[] = [];
  const kept = text.replace(MARKER, (_, refs: string) =>
    refs
      .split(/[,;]/)
      .map((r) => r.trim().toLowerCase())
      .map((r) => {
        if (known.has(r)) return `[[${r}]]`;
        dropped.push(r);
        return "";
      })
      .join(""),
  );
  return { text: dropped.length ? kept.replace(/[ \t]+([.,;:])/g, "$1").replace(/[ \t]+$/gm, "") : kept, dropped };
}

const FENCE = /(```[\s\S]*?(?:```|$))/g;

/** Refs cited in an answer, in order, each once. Diagrams and code don't count. */
export function citedRefs(text: string): string[] {
  const out = new Set<string>();
  for (const part of text.split(FENCE)) {
    if (part.startsWith("```")) continue;
    for (const m of part.matchAll(MARKER)) for (const ref of m[1].split(/[,;]/)) out.add(ref.trim().toLowerCase());
  }
  return [...out];
}

export const CITE_HREF = "#cite-";

/**
 * Turns markers into Markdown links the page renders as citation chips, numbered by their place in
 * `order` (by default, the order they first appear in this text). A marker still being streamed ("[[law:3f2") is held back until it's complete.
 */
export function linkCitations(text: string, order: string[] = citedRefs(text)): string {
  return text
    .split(FENCE)
    .map((part) => {
      if (part.startsWith("```")) return part;
      return part.replace(/\[\[[^\]]{0,120}\]?$/, "").replace(MARKER, (_, refs: string) =>
        refs
          .split(/[,;]/)
          .map((r) => r.trim().toLowerCase())
          .map((r) => `[${order.indexOf(r) + 1}](${CITE_HREF}${r.replace(":", "-")})`)
          .join(""),
      );
    })
    .join("");
}

export function refFromHref(href: string | undefined): string | null {
  if (!href?.startsWith(CITE_HREF)) return null;
  const ref = href.slice(CITE_HREF.length).replace("-", ":");
  return parseRef(ref) ? ref : null;
}

type MessageLike = { parts: readonly unknown[] };

const isSource = (v: unknown): v is TutorSource =>
  typeof v === "object" && v !== null && typeof (v as TutorSource).ref === "string" && typeof (v as TutorSource).label === "string" && typeof (v as TutorSource).text === "string";

/**
 * Every source the tools returned in a conversation, by ref. A fuller copy of a passage (from
 * read_source) replaces the excerpt.
 */
export function collectSources(messages: readonly MessageLike[]): Map<string, TutorSource> {
  const sources = new Map<string, TutorSource>();
  for (const message of messages) {
    for (const part of message.parts) {
      const output = (part as { output?: { sources?: unknown } } | null)?.output;
      if (!output || !Array.isArray(output.sources)) continue;
      for (const s of output.sources.filter(isSource)) {
        const old = sources.get(s.ref);
        if (!old || s.text.length > old.text.length) sources.set(s.ref, s);
      }
    }
  }
  return sources;
}

/** The words of a message, without tool calls. */
export function messageText(message: MessageLike): string {
  return message.parts
    .filter((p): p is { type: "text"; text: string } => (p as { type?: string }).type === "text" && typeof (p as { text?: unknown }).text === "string")
    .map((p) => p.text)
    .join("\n\n")
    .trim();
}
