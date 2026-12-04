// What AI says it found, checked. A finding has to point at words that are really in the content, and prove
// its point with words that are really in the source it names. Pure, so it can be unit-tested.

import { z } from "zod";
import { normalizeForQuote, quoteAppears } from "@/lib/ai/grounding";
import { locateQuote } from "@/lib/learn/generate";
import type { Part } from "./parts";
import type { Decision, Finding, FindingKind, NewFinding, Severity } from "./types";

const MAX_FINDINGS = 30;
const MIN_PROOF_CHARS = 10;

export type CheckSource = {
  /** "law:3f2a9c1b", "P1"… */
  ref: string;
  kind: "law" | "case" | "policy" | "procedure" | "rule";
  label: string;
  text: string;
  warnings: string[];
  law_section_id?: string;
  case_id?: string;
  document_id?: string;
  procedure_id?: string;
};

/** `outside_training_set` isn't here: that's a fact, not something to ask AI. */
const AI_KINDS = ["statute_conflict", "case_law_conflict", "policy_conflict", "internal_inconsistency", "missing_authority", "unverified_suggestion"] as const;
export const findingsSchema = z.object({
  findings: z.array(
    z.object({
      part: z.number().int().describe("The part's number"),
      kind: z.enum(AI_KINDS),
      severity: z.enum(["high", "medium", "low"]),
      quote: z.string().describe("The content's words, copied exactly. Empty only when something is missing"),
      source: z.string().describe("The ref of the source that proves it. Empty for internal_inconsistency and unverified_suggestion"),
      source_quote: z.string().describe("The source's words that prove it, copied exactly. For internal_inconsistency, the other words in the content"),
      problem: z.string(),
      suggestion: z.string(),
      replacement: z.string().describe("What to put in place of the quote, when swapping those words is the whole fix. Otherwise empty"),
    }),
  ),
});
export type FindingsOutput = z.infer<typeof findingsSchema>;

const NO_SOURCE = { source_label: "", source_quote: "", law_section_id: null, case_id: null, document_id: null, procedure_id: null } as const;
const CONFLICT_WITH: Record<CheckSource["kind"], FindingKind> = { law: "statute_conflict", case: "case_law_conflict", policy: "policy_conflict", procedure: "policy_conflict", rule: "policy_conflict" };
const atMost = (severity: Severity, cap: Severity): Severity => (cap === "low" || severity === "low" ? "low" : cap === "medium" ? "medium" : severity);

/** Staff don't see the refs the sources have in the prompt, so one that slips into a sentence becomes the source's name. */
const named = (text: string, byRef: Map<string, CheckSource>) =>
  text.trim().replace(/\[*\b((?:law|case|policy):[0-9a-f]{8}|[PR]\d{1,2})\b\]*/g, (whole, ref: string) => byRef.get(ref.toLowerCase())?.label ?? whole).slice(0, 4_000);

/**
 * AI's findings with what can be proven, proven. One about words that aren't in the content is dropped. One
 * whose source doesn't say what it claims is kept as an unverified suggestion, which never holds anything up.
 * `fits` says whether putting the replacement in place of the quote works.
 */
export function groundFindings(output: FindingsOutput, parts: Part[], sources: CheckSource[], fits: (fix: { partId: string; quote: string; replacement: string }) => boolean): NewFinding[] {
  const byRef = new Map(sources.map((s) => [s.ref.toLowerCase(), s]));
  const out: NewFinding[] = [];
  const seen = new Set<string>();
  for (const f of output.findings) {
    const problem = named(f.problem, byRef);
    const given = parts[f.part - 1];
    if (!problem || out.length === MAX_FINDINGS) continue;

    let part: Part | undefined = given;
    let quote = "";
    if (f.quote.trim()) {
      // The words decide where it is, if the number is off.
      part = [given, ...parts].find((p) => p && locateQuote(p.text, f.quote) !== null);
      quote = part ? (locateQuote(part.text, f.quote) ?? "").slice(0, 4_000) : "";
      if (!quote) continue;
    }
    if (!part) continue;

    const base = { part_id: part.id, part_label: part.label.slice(0, 200), quote, problem, suggestion: named(f.suggestion, byRef) };
    const replacement = f.replacement.trim();
    const fix = quote && replacement && replacement !== quote && replacement.length <= 8_000 && fits({ partId: part.id, quote, replacement }) ? replacement : null;

    let finding: NewFinding;
    if (f.kind === "internal_inconsistency") {
      const other = f.source_quote.trim() ? parts.find((p) => locateQuote(p.text, f.source_quote) !== null) : undefined;
      const words = other && locateQuote(other.text, f.source_quote)!;
      // Contradicting yourself takes two places.
      if (!other || !words || !quote || (other.id === part.id && normalizeForQuote(words) === normalizeForQuote(quote))) continue;
      finding = { ...NO_SOURCE, ...base, kind: f.kind, severity: f.severity, replacement: fix, source_label: other.label.slice(0, 400), source_quote: words.slice(0, 4_000) };
    } else {
      const source = f.kind === "unverified_suggestion" ? undefined : byRef.get(f.source.trim().replace(/^\[+|\]+$/g, "").toLowerCase());
      const proven = source && f.source_quote.trim().length >= MIN_PROOF_CHARS && quoteAppears(f.source_quote, source.text);
      finding = proven
        ? {
            ...base,
            kind: f.kind === "missing_authority" ? f.kind : CONFLICT_WITH[source.kind],
            severity: f.kind === "missing_authority" ? atMost(f.severity, "medium") : f.severity,
            replacement: fix,
            source_label: source.label.slice(0, 400),
            source_quote: f.source_quote.trim().slice(0, 4_000),
            law_section_id: source.law_section_id ?? null,
            case_id: source.case_id ?? null,
            document_id: source.document_id ?? null,
            procedure_id: source.procedure_id ?? null,
          }
        : { ...NO_SOURCE, ...base, kind: "unverified_suggestion", severity: "low", replacement: null };
    }
    const same = [finding.kind, finding.part_id, normalizeForQuote(finding.quote), finding.source_label, finding.quote ? "" : finding.problem].join("|");
    if (seen.has(same)) continue;
    seen.add(same);
    out.push(finding);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// What needs no AI
// ---------------------------------------------------------------------------------------------
export type UsedAuthority = { kind: "law" | "case"; id: string; label: string; partId: string; partLabel: string; /** The section isn't in the code any more. */ removed: boolean; treatment: string; treatmentNote: string; inTraining: boolean };

/** Findings that follow from the library itself: repealed sections, overruled cases, sources trainees can't open. */
export function knownFindings(used: UsedAuthority[]): NewFinding[] {
  const out: NewFinding[] = [];
  const seen = new Set<string>();
  for (const u of used) {
    if (seen.has(u.id)) continue;
    seen.add(u.id);
    const add = (kind: FindingKind, severity: Severity, problem: string, suggestion: string) =>
      out.push({ ...NO_SOURCE, kind, severity, part_id: u.partId, part_label: u.partLabel.slice(0, 200), quote: "", problem, suggestion, replacement: null, source_label: u.label.slice(0, 400), law_section_id: u.kind === "law" ? u.id : null, case_id: u.kind === "case" ? u.id : null });
    const note = u.treatmentNote ? ` ${u.treatmentNote}` : "";
    if (u.kind === "law" && u.removed) add("outdated_source", "high", `${u.label} isn't in the latest version of the code. It may have been repealed or renumbered.`, "Use the section that replaced it, or take it out.");
    if (u.kind === "case" && u.treatment === "overruled") add("outdated_source", "medium", `${u.label} is marked overruled.${note}`, "Make sure it's only taught as a case that no longer holds, or take it out.");
    if (u.kind === "case" && u.treatment === "limited") add("outdated_source", "low", `${u.label} is marked limited by later decisions.${note}`, "Make sure the limit is taught too.");
    if (!u.inTraining && !u.removed) add("outside_training_set", "low", `${u.label} isn't in your training set, so trainees won't find it under Law.`, "Add it to the training set, or use one that's in it.");
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Decisions that still stand
// ---------------------------------------------------------------------------------------------
const within = (a: string, b: string) => {
  const [x, y] = [normalizeForQuote(a), normalizeForQuote(b)];
  return x === y || (x !== "" && y !== "" && (x.includes(y) || y.includes(x)));
};

/**
 * Gives findings that staff settled before the same decision again. It has to be about the same words, proven by
 * the same words of the same source: when the source changed, it's a new question.
 */
export function carryDecisions(found: NewFinding[], before: Finding[]): (NewFinding & Decision)[] {
  const settled = before.filter((b) => b.status !== "open");
  return found.map((f) => {
    const old = settled.find(
      (b) =>
        b.kind === f.kind &&
        b.part_id === f.part_id &&
        b.law_section_id === f.law_section_id &&
        b.case_id === f.case_id &&
        b.document_id === f.document_id &&
        b.procedure_id === f.procedure_id &&
        within(b.quote, f.quote) &&
        within(b.source_quote, f.source_quote) &&
        // Without any words to go by, only the same sentence is the same finding.
        (f.quote !== "" || f.source_quote !== "" || b.problem === f.problem),
    );
    return { ...f, status: old?.status ?? "open", note: old?.note ?? "", resolved_by: old?.resolved_by ?? null, resolved_at: old?.resolved_at ?? null };
  });
}

const RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
/** Serious first, then in the order of the content. */
export const inOrderOfWeight = <T extends Pick<NewFinding, "severity" | "part_id">>(findings: T[], parts: Pick<Part, "id">[]): T[] => {
  const place = (id: string) => parts.findIndex((p) => p.id === id);
  return [...findings].sort((a, b) => RANK[a.severity] - RANK[b.severity] || place(a.part_id) - place(b.part_id));
};
