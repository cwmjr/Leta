// What the AI returns when it proposes an agency's library setup from its documents, and how that
// becomes reviewable proposals. Pure, so it can be unit-tested without calling a model: it drops
// anything that already exists, cleans values to fit the database, resolves references, and
// checks each source quote against the cited document.

import { z } from "zod";
import { quoteAppears } from "@/lib/ai/grounding";
import { MODELS, estimateCostUsd, roughTokens } from "@/lib/ai/models";
import { toFieldKey } from "@/lib/forms/field-key";
import type { ObjectiveKind } from "./types";

/** About 150,000 tokens of documents: plenty for a policy manual, and keeps a run near $1. */
export const MAX_PROPOSAL_CHARS = 600_000;
/** Allowance for the instructions and library listing, and for the model's answer. */
const OVERHEAD_INPUT_TOKENS = 4_000;
const EXPECTED_OUTPUT_TOKENS = 14_000;

/** Estimated cost of one proposal run over documents with this many characters. */
export function estimateProposalCost(documentChars: number): number {
  return estimateCostUsd(MODELS.libraryProposals, {
    inputTokens: roughTokens(documentChars) + OVERHEAD_INPUT_TOKENS,
    outputTokens: EXPECTED_OUTPUT_TOKENS,
  });
}

export type ProposalKind = "category" | "event_tag" | "objective" | "procedure" | "policy_rule" | "field_guidance";

export const PROPOSAL_KIND_LABELS: Record<ProposalKind, string> = {
  category: "Categories",
  event_tag: "Events",
  objective: "Objectives",
  procedure: "Procedures",
  policy_rule: "Policy rules",
  field_guidance: "Form field guidance",
};

/**
 * The order suggestions are accepted in: objectives and procedures name a category, and policy rules name categories,
 * events and procedures, so those have to be in the library first.
 */
export const PROPOSAL_ORDER: ProposalKind[] = ["category", "event_tag", "objective", "procedure", "policy_rule", "field_guidance"];

const OBJECTIVE_KINDS = ["report_writing", "form", "procedure", "statute", "case_law", "policy"] as const satisfies readonly ObjectiveKind[];

const source = z
  .object({
    document_id: z.string().describe("The id of the document this comes from"),
    quote: z.string().describe("Words copied exactly from that document that support this, about 10 to 40 words"),
  })
  .describe("Where the document says this");

export const proposalOutputSchema = z.object({
  categories: z
    .array(z.object({ name: z.string().describe("Short call type, e.g. Domestic Violence"), description: z.string(), source }))
    .describe("Kinds of calls or incidents the documents cover"),
  events: z
    .array(z.object({ label: z.string().describe("Short name, e.g. Arrest, Vehicle tow"), description: z.string(), source }))
    .describe("Things that happen during a call and trigger paperwork or steps"),
  objectives: z
    .array(
      z.object({
        code: z.string().describe("Short code, letters and digits, e.g. VEH-01"),
        title: z.string().describe("What a trainee must be able to do, starting with a verb"),
        kind: z.enum(OBJECTIVE_KINDS),
        category: z.string().describe("Name of an existing or proposed category, or empty"),
        description: z.string(),
        source,
      }),
    )
    .describe("Measurable things trainees must learn, each tied to the documents"),
  procedures: z
    .array(
      z.object({
        title: z.string(),
        description: z.string(),
        category: z.string().describe("Name of an existing or proposed category, or empty"),
        steps: z
          .array(z.object({ text: z.string(), required: z.boolean().describe("False only if policy says the step is optional or conditional"), note: z.string() }))
          .describe("In the order policy gives them"),
        source,
      }),
    )
    .describe("Step-by-step procedures the documents spell out"),
  policy_rules: z
    .array(
      z.object({
        name: z.string().describe("e.g. Impound requires the storage form"),
        description: z.string(),
        when_categories: z.array(z.string()).describe("Category names; the rule applies to calls in any of them. Empty for any category"),
        when_events: z.array(z.string()).describe("Event labels; the rule applies only when all of them happen. Empty for no event condition"),
        requires_forms: z.array(z.string()).describe("Ids of listed forms that policy requires"),
        requires_procedures: z.array(z.string()).describe("Titles of existing or proposed procedures that policy requires"),
        source,
      }),
    )
    .describe("When policy requires a form or a procedure"),
  field_guidance: z
    .array(
      z.object({
        form_id: z.string(),
        field_key: z.string(),
        guidance: z.string().describe("How to fill in this field according to the documents, one to three sentences"),
        source,
      }),
    )
    .describe("Guidance for fields of the listed forms, only where the documents say something specific"),
});

export type ProposalOutput = z.infer<typeof proposalOutputSchema>;

export type LibraryContext = {
  documents: { id: string; title: string; text: string }[];
  categories: { id: string; name: string }[];
  events: { id: string; key: string; label: string }[];
  objectives: { code: string; title: string }[];
  procedures: { id: string; title: string }[];
  ruleNames: string[];
  /** Fields come from each form's draft when it has one, since accepted guidance goes there. */
  forms: { id: string; name: string; code: string; fields: { key: string; label: string; field_type: string; guidance: string }[] }[];
};

export type ProposalRow = {
  kind: ProposalKind;
  title: string;
  payload: Record<string, unknown>;
  source_document_id: string | null;
  source_quote: string;
  quote_verified: boolean;
};

const clip = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);
const lower = (s: string) => s.trim().toLowerCase();

/** An event key in the database's format: lowercase words joined by underscores, 40 characters. */
export function toEventKey(label: string): string {
  return (
    toFieldKey(label)
      .replace(/^f_/, "")
      .slice(0, 40)
      .replace(/_+$/, "") || "event"
  );
}

/** An objective code in the database's format: letters, digits, dot, dash, underscore; 24 characters. */
export function toObjectiveCode(code: string): string {
  return code
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "-")
    .replace(/[^A-Z0-9._-]/g, "")
    .replace(/^[^A-Z0-9]+/, "")
    .slice(0, 24);
}

/** The next free number for a code that's taken: DV-04 becomes DV-05, or DV-12 when it's taken up to 11. */
export function freeCode(code: string, taken: ReadonlySet<string>): string {
  const m = /^(.*?)(\d*)$/.exec(code)!;
  const stem = (m[1] || "OBJ-").slice(0, 19);
  const width = Math.max(2, m[2].length);
  for (let n = Number(m[2] || 0) + 1; ; n++) {
    const next = `${stem}${String(n).padStart(width, "0")}`;
    if (!taken.has(next)) return next;
  }
}

/**
 * `renumber` gives an objective whose code is taken the next free one instead of dropping it. Parts of a manual are read
 * at the same time, so two can start a subject at 01.
 */
export function buildProposalRows(output: ProposalOutput, ctx: LibraryContext, { renumber = false }: { renumber?: boolean } = {}): ProposalRow[] {
  const rows: ProposalRow[] = [];
  const docs = new Map(ctx.documents.map((d) => [d.id, d]));

  const cite = (s: { document_id: string; quote: string }) => {
    const doc = docs.get(s.document_id.trim());
    const quote = clip(s.quote, 2000);
    return {
      source_document_id: doc?.id ?? null,
      source_quote: quote,
      quote_verified: doc ? quoteAppears(quote, doc.text) : false,
    };
  };

  // Categories
  const categoryNames = new Set(ctx.categories.map((c) => lower(c.name)));
  for (const c of output.categories) {
    const name = clip(c.name, 80);
    if (!name || categoryNames.has(lower(name))) continue;
    categoryNames.add(lower(name));
    rows.push({ kind: "category", title: name, payload: { name, description: clip(c.description, 2000) }, ...cite(c.source) });
  }

  // Events (keys must be unique; rules refer to events by label or key)
  const eventKeys = new Map<string, string>(); // label or key (lowercase) -> key
  for (const e of ctx.events) {
    eventKeys.set(lower(e.key), e.key);
    eventKeys.set(lower(e.label), e.key);
  }
  const takenKeys = new Set(ctx.events.map((e) => e.key));
  for (const e of output.events) {
    const label = clip(e.label, 80);
    const key = toEventKey(label);
    if (!label || takenKeys.has(key)) continue;
    takenKeys.add(key);
    eventKeys.set(lower(label), key);
    eventKeys.set(key, key);
    rows.push({ kind: "event_tag", title: label, payload: { key, label, description: clip(e.description, 1000) }, ...cite(e.source) });
  }

  // Objectives
  const codes = new Set(ctx.objectives.map((o) => o.code.toUpperCase()));
  const objectiveTitles = new Set(ctx.objectives.map((o) => lower(o.title)));
  for (const o of output.objectives) {
    const title = clip(o.title, 200);
    let code = toObjectiveCode(o.code);
    if (renumber && code && codes.has(code)) code = freeCode(code, codes);
    if (!code || !title || codes.has(code) || objectiveTitles.has(lower(title))) continue;
    codes.add(code);
    objectiveTitles.add(lower(title));
    rows.push({
      kind: "objective",
      title: `${code} ${title}`,
      payload: { code, title, kind: o.kind, description: clip(o.description, 4000), category_name: clip(o.category, 80) },
      ...cite(o.source),
    });
  }

  // Procedures
  const procedureTitles = new Set(ctx.procedures.map((p) => lower(p.title)));
  for (const p of output.procedures) {
    const title = clip(p.title, 200);
    const steps = p.steps
      .map((s) => ({ text: clip(s.text, 1000), required: s.required, note: clip(s.note, 2000) }))
      .filter((s) => s.text)
      .slice(0, 200);
    if (!title || steps.length === 0 || procedureTitles.has(lower(title))) continue;
    procedureTitles.add(lower(title));
    rows.push({
      kind: "procedure",
      title,
      payload: { title, description: clip(p.description, 4000), category_name: clip(p.category, 80), steps },
      ...cite(p.source),
    });
  }

  // Policy rules: keep only references that exist or are proposed above.
  const ruleNames = new Set(ctx.ruleNames.map(lower));
  const formIds = new Set(ctx.forms.map((f) => f.id));
  for (const r of output.policy_rules) {
    const name = clip(r.name, 160);
    if (!name || ruleNames.has(lower(name))) continue;
    const categories = [...new Set(r.when_categories.map((c) => clip(c, 80)).filter((c) => categoryNames.has(lower(c))))];
    const events = [...new Set(r.when_events.map((e) => eventKeys.get(lower(e)) ?? eventKeys.get(toEventKey(e))).filter((k): k is string => !!k))];
    const forms = [...new Set(r.requires_forms.map((f) => f.trim()).filter((f) => formIds.has(f)))];
    const procedures = [...new Set(r.requires_procedures.map((p) => clip(p, 200)).filter((p) => procedureTitles.has(lower(p))))];
    if (categories.length + events.length === 0 || forms.length + procedures.length === 0) continue;
    ruleNames.add(lower(name));
    rows.push({
      kind: "policy_rule",
      title: name,
      payload: {
        name,
        description: clip(r.description, 2000),
        category_names: categories,
        event_keys: events,
        form_ids: forms,
        procedure_titles: procedures,
      },
      ...cite(r.source),
    });
  }

  // Field guidance for fields that exist on the listed forms and have none yet.
  const forms = new Map(ctx.forms.map((f) => [f.id, f]));
  const guided = new Set<string>();
  for (const g of output.field_guidance) {
    const form = forms.get(g.form_id.trim());
    const field = form?.fields.find((f) => f.key === g.field_key.trim());
    const guidance = g.guidance.trim().slice(0, 4000);
    if (!form || !field || !guidance || field.guidance.trim() || guided.has(`${form.id}:${field.key}`)) continue;
    guided.add(`${form.id}:${field.key}`);
    rows.push({
      kind: "field_guidance",
      title: `${form.name} › ${field.label}`,
      payload: { form_id: form.id, form_name: form.name, field_key: field.key, field_label: field.label, guidance },
      ...cite(g.source),
    });
  }

  return rows;
}

/** The library as it will be once these are accepted, so what's read next builds on them. */
export function withRows(ctx: LibraryContext, rows: Pick<ProposalRow, "kind" | "payload">[]): LibraryContext {
  const of = (kind: ProposalKind) => rows.filter((r) => r.kind === kind).map((r) => r.payload as Record<string, string>);
  return {
    ...ctx,
    categories: [...ctx.categories, ...of("category").map((p) => ({ id: "", name: p.name }))],
    events: [...ctx.events, ...of("event_tag").map((p) => ({ id: "", key: p.key, label: p.label }))],
    objectives: [...ctx.objectives, ...of("objective").map((p) => ({ code: p.code, title: p.title }))],
    procedures: [...ctx.procedures, ...of("procedure").map((p) => ({ id: "", title: p.title }))],
    ruleNames: [...ctx.ruleNames, ...of("policy_rule").map((p) => p.name)],
  };
}

const attr = (s: string) => s.replace(/["<>\n]/g, " ").trim();
/** Keeps document text from closing its own tag early. */
const body = (s: string) => s.replace(/<\/?(document|form)\b[^>]*>/gi, "");

/** The documents and current library, written out for the model. */
export function describeLibrary(ctx: LibraryContext): string {
  const list = (items: string[]) => (items.length ? items.map((i) => `- ${i}`).join("\n") : "(none yet)");
  const forms = ctx.forms.length
    ? ctx.forms
        .map(
          (f) =>
            `<form id="${f.id}" name="${attr(f.name)}"${f.code ? ` code="${attr(f.code)}"` : ""}>\n${
              f.fields.length
                ? f.fields.map((x) => `${x.key}: ${x.label} (${x.field_type})${x.guidance.trim() ? " [has guidance]" : ""}`).join("\n")
                : "(no fields laid out yet)"
            }\n</form>`,
        )
        .join("\n")
    : "(none yet)";
  return [
    "## What the agency's library already has (don't propose these again)",
    `Categories:\n${list(ctx.categories.map((c) => c.name))}`,
    `Events:\n${list(ctx.events.map((e) => `${e.label} (${e.key})`))}`,
    `Objectives:\n${list(ctx.objectives.map((o) => `${o.code} ${o.title}`))}`,
    `Procedures:\n${list(ctx.procedures.map((p) => p.title))}`,
    `Policy rules:\n${list(ctx.ruleNames)}`,
    `Forms (rules can only require these; guidance can only target fields not marked [has guidance]):\n${forms}`,
    "## The agency's documents",
    ...ctx.documents.map((d) => `<document id="${d.id}" title="${attr(d.title)}">\n${body(d.text)}\n</document>`),
  ].join("\n\n");
}
