// Row types for compliance checks (migration 20261209000100_compliance.sql), and how they're called.

export const FINDING_KINDS = {
  statute_conflict: "Conflicts with a statute",
  case_law_conflict: "Conflicts with case law",
  policy_conflict: "Conflicts with your policy",
  internal_inconsistency: "Contradicts itself",
  outdated_source: "Relies on something outdated",
  missing_authority: "Leaves out a source that matters",
  outside_training_set: "Not in your training set",
  unverified_suggestion: "Not verified",
} as const;
export type FindingKind = keyof typeof FINDING_KINDS;

export type Severity = "high" | "medium" | "low";
export const SEVERITIES: Severity[] = ["high", "medium", "low"];
export const SEVERITY_LABELS: Record<Severity, string> = { high: "Serious", medium: "Worth fixing", low: "Minor" };

export type FindingStatus = "open" | "dismissed" | "legal_review";
export type CheckReason = "written" | "publish" | "asked" | "source_changed";

export type NewFinding = {
  kind: FindingKind;
  severity: Severity;
  /** The block or task it's in. For a scenario also "facts" and "guide". */
  part_id: string;
  part_label: string;
  /** The content's own words. Empty when something is missing. */
  quote: string;
  problem: string;
  suggestion: string;
  /** What to put in place of the quote, when that's all it takes. */
  replacement: string | null;
  source_label: string;
  source_quote: string;
  law_section_id: string | null;
  case_id: string | null;
  document_id: string | null;
  procedure_id: string | null;
};

export type Decision = { status: FindingStatus; note: string; resolved_by: string | null; resolved_at: string | null };
export type Finding = NewFinding & Decision & { id: string; sort_order: number };

/** The latest finished check that says anything about a version, and whether it still holds. */
export type ContentCheck = {
  id: string;
  /** It looked at exactly this text, and no source has changed since. */
  current: boolean;
  /** The text was edited after it. */
  edited: boolean;
  outdatedBy: string | null;
  checkedAt: string;
  sources: number;
  note: string;
  findings: Finding[];
};

export type CheckState = {
  check: ContentCheck | null;
  /** One is under way. */
  running: boolean;
  /** Why the latest try didn't work, if that's newer than the check. */
  lastError: string | null;
};

export type CheckOverview = {
  kind: "lesson" | "scenario";
  content_id: string;
  title: string;
  module_id: string | null;
  module_title: string | null;
  version_id: string;
  version_status: "draft" | "published";
  /** The latest check of this exact text. */
  check_id: string | null;
  checked_at: string | null;
  outdated_by: string | null;
  /** Findings that aren't settled. */
  high: number;
  medium: number;
  low: number;
  earlier_check: boolean;
  running: boolean;
  last_error: string | null;
};

/** Serious, and nobody has settled it: something set aside for a legal advisor isn't settled. */
export const isBlocking = (f: Pick<Finding, "severity" | "status">) => f.severity === "high" && f.status !== "dismissed";

/** A quote as readers see it: without citations, markdown, or the code around a flowchart's words. */
export const readable = (quote: string) =>
  quote
    .replace(/\w+[[{(]+"([^"]*)"[\]})]+/g, "$1")
    .replace(/\w+ -- "([^"]*)" -->\s*/g, "$1 → ")
    .replace(/\s*\[\[[^\]]*\]\]/g, "")
    .replace(/\*\*|`|^#{1,6}\s+/gm, "")
    .trim() || quote;

export const ASSISTIVE_NOTE ="This compares the content with what's in your library. It isn't legal advice, and it can miss things.";
