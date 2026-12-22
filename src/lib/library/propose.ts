import "server-only";
import { generateText, Output } from "ai";
import type { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { AiNotConfiguredError, gatewayOptions, isAiConfigured } from "@/lib/ai/gateway";
import { finishJob, startJob } from "@/lib/ai/jobs";
import { MODELS, estimateCostUsd } from "@/lib/ai/models";
import { assertWithinBudget, recordUsage, reportedCost } from "@/lib/ai/usage";
import {
  MAX_PROPOSAL_CHARS,
  buildProposalRows,
  describeLibrary,
  estimateProposalCost,
  proposalOutputSchema,
  withRows,
  type LibraryContext,
  type ProposalKind,
  type ProposalOutput,
  type ProposalRow,
} from "./proposals";
import { outline, splitParts, type Part, type PartChunk } from "./parts";

type Db = Awaited<ReturnType<typeof createClient>>;
type AgencyRef = { id: string; name: string; ai_monthly_budget_usd: number };

export class ProposalInputError extends Error {
  readonly name = "ProposalInputError";
}

const SYSTEM = `You help a police department's training administrator set up Elassan, the department's training platform, from the department's own documents (policy manual, report-writing manual, procedures).

Propose library items the administrator can accept or dismiss one by one:
- categories: the kinds of calls or incidents the documents cover (for example Domestic Violence, Vehicle Impound). Broad enough to group lessons and scenarios.
- events: things that happen during a call and trigger paperwork or required steps (for example Arrest, Vehicle tow, Use of force).
- objectives: measurable things a trainee must be able to do, each starting with a verb, with a short code such as VEH-01 and the kind that fits best.
- procedures: step-by-step procedures exactly as the documents give them, in order. Mark a step not required only when the document says it is optional or conditional.
- policy_rules: when the documents require a listed form or a procedure for a kind of call or an event. Only propose a rule when the documents clearly require it.
- field_guidance: for fields of the listed forms, how to fill them in according to the documents (for example what "time of tow" means). Only where the documents say something specific about that field.

Rules for every proposal:
- Base it only on the documents provided. Never rely on outside knowledge of any state's law or another agency's practice.
- Cite one document by its id and copy a short quote from it word for word as the source. The quote is checked against the document, so copy it exactly.
- Use the department's own terms and form names.
- Don't propose anything the library already has, and don't repeat yourself.
- Fewer well-supported proposals are better than many weak ones. Leave a list empty when the documents don't support anything for it.
- Skip chapters about running the department, such as leave, uniforms, promotions, evaluations, discipline and budgets. The library is for training officers in what they do on calls and how they document it.
- Never include personal information about real people.`;

/** What to tell the model when it's reading one part of a longer manual. */
const partNote = (n: number, of: number) =>
  `This is part ${n} of ${of} of a long manual; the other parts are read separately. Use the library's existing categories and events wherever one fits, and add a new one only for a kind of call or event that none of them covers. Propose at most 5 objectives from this part, the ones that matter most in training, and every procedure it spells out.`;

type Chunk = PartChunk & { document_id: string };

const loadChunks = (supabase: Db, agencyId: string, documentIds: string[]) =>
  fetchAll<Chunk>((from, to) =>
    supabase
      .from("standards_chunks")
      .select("document_id, ordinal, heading, content, page_from")
      .eq("agency_id", agencyId)
      .in("document_id", documentIds)
      .order("document_id")
      .order("ordinal")
      .range(from, to),
  );

/** A document's text put back together from its sections, marking where pages start. */
function chunkText(chunks: PartChunk[]): string {
  const parts: string[] = [];
  let page: number | null = null;
  for (const c of chunks) {
    if (c.page_from != null && c.page_from !== page) parts.push(`[page ${c.page_from}]`);
    page = c.page_from;
    parts.push(c.content);
  }
  return parts.join("\n\n");
}

/** What the library has, and what's waiting to be accepted into it. */
async function loadLibrary(supabase: Db, agencyId: string): Promise<Omit<LibraryContext, "documents">> {
  const [categories, events, objectives, procedures, rules, forms, waiting] = await Promise.all([
    supabase.from("categories").select("id, name").eq("agency_id", agencyId).is("archived_at", null),
    supabase.from("event_tags").select("id, key, label").eq("agency_id", agencyId),
    supabase.from("objectives").select("code, title").eq("agency_id", agencyId),
    supabase.from("procedures").select("id, title").eq("agency_id", agencyId),
    supabase.from("policy_rules").select("name").eq("agency_id", agencyId),
    supabase
      .from("department_forms")
      .select("id, name, code, current_version_id, form_versions!form_versions_agency_id_form_id_fkey(id, status)")
      .eq("agency_id", agencyId)
      .is("archived_at", null),
    supabase.from("ai_proposals").select("kind, payload").eq("agency_id", agencyId).eq("status", "pending").limit(1000),
  ]);

  // Fields of each form's draft, or its published version when there's no draft. Accepted
  // guidance goes into the draft, so this is where the model can see what's already covered.
  const formRows = forms.data ?? [];
  const versionFor = new Map<string, string>();
  for (const f of formRows) {
    const versions = (f.form_versions ?? []) as { id: string; status: string }[];
    const pick = versions.find((v) => v.status === "draft")?.id ?? f.current_version_id;
    if (pick) versionFor.set(f.id, pick);
  }
  const { data: fields } = versionFor.size
    ? await supabase
        .from("form_fields")
        .select("form_version_id, key, label, field_type, guidance, tab_order")
        .in("form_version_id", [...versionFor.values()])
        .order("tab_order")
    : { data: [] as { form_version_id: string; key: string; label: string; field_type: string; guidance: string }[] };

  const library: LibraryContext = {
    documents: [],
    categories: categories.data ?? [],
    events: events.data ?? [],
    objectives: objectives.data ?? [],
    procedures: procedures.data ?? [],
    ruleNames: (rules.data ?? []).map((r) => r.name),
    forms: formRows.map((f) => ({
      id: f.id,
      name: f.name,
      code: f.code ?? "",
      fields: (fields ?? [])
        .filter((x) => x.form_version_id === versionFor.get(f.id))
        .map(({ key, label, field_type, guidance }) => ({ key, label, field_type, guidance: guidance ?? "" })),
    })),
  };  return withRows(library, (waiting.data ?? []) as Pick<ProposalRow, "kind" | "payload">[]);
}

async function loadContext(supabase: Db, agencyId: string, documentIds: string[]): Promise<LibraryContext> {
  const [docs, chunks, library] = await Promise.all([
    supabase.from("standards_documents").select("id, title, ingest_status").eq("agency_id", agencyId).in("id", documentIds),
    loadChunks(supabase, agencyId, documentIds),
    loadLibrary(supabase, agencyId),
  ]);
  const ready = (docs.data ?? []).filter((d) => d.ingest_status === "ready");
  if (ready.length === 0) throw new ProposalInputError("Choose at least one indexed document.");
  return { ...library, documents: ready.map((d) => ({ id: d.id, title: d.title, text: chunkText(chunks.filter((c) => c.document_id === d.id)) })) };
}

export type ProposalRunResult = { jobId: string; counts: Partial<Record<ProposalKind, number>>; total: number; costUsd: number };

/**
 * Reads the chosen documents with the model and stores what it proposes for review. Nothing in
 * the library changes until an admin accepts a proposal.
 */
export async function runLibraryProposals(
  supabase: Db,
  agency: AgencyRef,
  userId: string,
  documentIds: string[],
): Promise<ProposalRunResult> {
  if (!isAiConfigured()) throw new AiNotConfiguredError();
  const ctx = await loadContext(supabase, agency.id, documentIds);
  const chars = ctx.documents.reduce((n, d) => n + d.text.length, 0);
  if (chars > MAX_PROPOSAL_CHARS) {
    throw new ProposalInputError("Those documents are too long to read together. Choose fewer, or set up a long manual on its own under Policy.");
  }
  await assertWithinBudget(agency, estimateProposalCost(chars));

  const { rows, costUsd, jobId } = await propose(supabase, agency, userId, ctx, { model: MODELS.libraryProposals, input: { document_ids: ctx.documents.map((d) => d.id), chars } });
  const counts: Partial<Record<ProposalKind, number>> = {};
  for (const r of rows) counts[r.kind] = (counts[r.kind] ?? 0) + 1;
  return { jobId, counts, total: rows.length, costUsd };
}

type ProposeOptions = {
  model: string;
  /** Kept with the run. `document_id` and `part` say which part of which manual it was, to carry on from there. */
  input: Record<string, unknown>;
  note?: string;
  /** Turns what the model said into rows. Given when parts are read at the same time and have to agree. */
  toRows?: (output: ProposalOutput) => ProposalRow[];
};

/** One request to the model, recorded, with what it proposes stored for review. */
async function propose(supabase: Db, agency: AgencyRef, userId: string, ctx: LibraryContext, { model, input, note, toRows }: ProposeOptions) {
  const jobId = await startJob(supabase, { agencyId: agency.id, userId, kind: "library_proposals", model, input });
  let costUsd = 0;
  try {
    const result = await generateText({
      model,
      instructions: SYSTEM,
      output: Output.object({ schema: proposalOutputSchema }),
      prompt: [`Agency: ${agency.name}`, note, describeLibrary(ctx), "Propose the library setup these documents support."].filter(Boolean).join("\n\n"),
      maxOutputTokens: 32_000,
      providerOptions: gatewayOptions({ userId, agencyId: agency.id, feature: "library_proposals" }),
    });
    costUsd = await recordUsage({
      agencyId: agency.id,
      userId,
      feature: "library_proposals",
      model,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      cacheReadTokens: result.usage.inputTokenDetails.cacheReadTokens,
      cacheWriteTokens: result.usage.inputTokenDetails.cacheWriteTokens,
      reportedCostUsd: reportedCost(result.providerMetadata),
      jobId,
    });
    const rows = toRows ? toRows(result.output) : buildProposalRows(result.output, ctx);
    if (rows.length) {
      const { error } = await supabase.from("ai_proposals").insert(rows.map((r) => ({ ...r, agency_id: agency.id, job_id: jobId })));
      if (error) throw new Error(`Couldn't save proposals: ${error.message}`);
    }
    const counts: Partial<Record<ProposalKind, number>> = {};
    for (const r of rows) counts[r.kind] = (counts[r.kind] ?? 0) + 1;
    await finishJob(supabase, jobId, { ok: true, costUsd, summary: { ...counts, total: rows.length, unverified: rows.filter((r) => !r.quote_verified).length } });
    return { rows, costUsd, jobId };
  } catch (error) {
    await finishJob(supabase, jobId, { ok: false, costUsd, error: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------
// Long manuals, a few parts per request
// ---------------------------------------------------------------------------------------------
/** Parts read at the same time. Each takes about half a minute, and a request has five. */
const AT_ONCE = 6;
const OUTLINE = "outline";
const partKey = (p: Part) => `${p.from}-${p.to}`;
/** Measured: about 3,700 tokens of answer for a part with plenty in it. */
const PART_OUTPUT_TOKENS = 4_000;
const partsCost = (parts: Part[]) =>
  estimateCostUsd(MODELS.libraryProposalParts, { inputTokens: parts.reduce((n, p) => n + Math.ceil(p.chars / 3) + 6_000, 0), outputTokens: parts.length * PART_OUTPUT_TOKENS });

const OUTLINE_NOTE = `The document below is only the list of chapters of a long manual, which is read chapter by chapter afterwards. Propose just the categories and events the whole manual calls for, and leave every other list empty. Aim for 10 to 25 categories that together cover the kinds of calls and field work in it, with no two overlapping. Quote a chapter's line as the source.`;

export type SetUpProgress = { done: number; total: number; finished: boolean };

/**
 * Reads the next few parts of a document, and says how far along it is. A short document is one part, read by the
 * larger model. A long manual starts from its list of chapters, so parts share one set of categories. Which parts are
 * done is known from the runs recorded since it was indexed, so stopping loses nothing.
 */
export async function setUpNextParts(supabase: Db, agency: AgencyRef, userId: string, documentId: string): Promise<SetUpProgress> {
  if (!isAiConfigured()) throw new AiNotConfiguredError();
  const { data: doc } = await supabase.from("standards_documents").select("id, title, ingest_status, ingested_at").eq("agency_id", agency.id).eq("id", documentId).maybeSingle();
  if (doc?.ingest_status !== "ready") throw new ProposalInputError("That document hasn't been read yet.");
  const chunks = await loadChunks(supabase, agency.id, [documentId]);
  const parts = splitParts(chunks);
  if (parts.length <= 1) {
    await runLibraryProposals(supabase, agency, userId, [documentId]);
    return { done: 1, total: 1, finished: true };
  }

  const read = await finishedParts(supabase, agency.id, documentId, doc.ingested_at);
  const left = parts.filter((p) => !read.has(partKey(p)));
  const total = parts.length;
  const model = MODELS.libraryProposalParts;
  if (!left.length) return { done: total, total, finished: true };
  // The whole of what's left, so a manual isn't started that the budget can't finish.
  await assertWithinBudget(agency, partsCost(left));

  const library = await loadLibrary(supabase, agency.id);
  if (!read.has(OUTLINE)) {
    const contents = outline(chunks);
    if (contents) {
      const ctx = { ...library, documents: [{ id: doc.id, title: doc.title, text: contents }] };
      await propose(supabase, agency, userId, ctx, {
        model,
        input: { document_id: documentId, part: OUTLINE, parts: total },
        note: OUTLINE_NOTE,
        toRows: (output) => buildProposalRows({ ...output, objectives: [], procedures: [], policy_rules: [], field_guidance: [] }, ctx),
      });
      return { done: total - left.length, total, finished: false };
    }
  }

  // Read at the same time, but each builds on what the ones before it added, so nothing is proposed twice.
  let known: LibraryContext = { ...library, documents: [] };
  const next = left.slice(0, AT_ONCE);
  const results = await Promise.allSettled(
    next.map((p) => {
      const documents = [{ id: doc.id, title: doc.title, text: chunkText(chunks.filter((c) => c.ordinal >= p.from && c.ordinal <= p.to)) }];
      return propose(supabase, agency, userId, { ...library, documents }, {
        model,
        input: { document_id: documentId, part: partKey(p), parts: total },
        note: partNote(parts.indexOf(p) + 1, total),
        toRows: (output) => {
          const rows = buildProposalRows(output, { ...known, documents }, { renumber: true });
          known = withRows(known, rows);
          return rows;
        },
      });
    }),
  );
  const failed = results.filter((r) => r.status === "rejected");
  // A part that failed is left for the next request. Only when none worked is there something to report.
  if (failed.length === next.length) throw failed[0].reason;
  const done = total - left.length + next.length - failed.length;
  return { done, total, finished: done === total };
}

async function finishedParts(supabase: Db, agencyId: string, documentId: string, since: string | null): Promise<Set<string>> {
  const rows = await fetchAll<{ part: string }>((from, to) => {
    const q = supabase.from("generation_jobs").select("id, part:input->>part").eq("agency_id", agencyId).eq("kind", "library_proposals").eq("status", "succeeded").eq("input->>document_id", documentId);
    return (since ? q.gte("created_at", since) : q).order("id").range(from, to) as unknown as PromiseLike<{ data: { part: string }[] | null; error: { message: string } | null }>;
  });
  return new Set(rows.map((r) => r.part));
}

/** How far AI has got with setting up from each document: nothing for one it hasn't started. */
export async function setUpProgress(supabase: Db, agencyId: string): Promise<Map<string, SetUpProgress>> {
  const rows = await fetchAll<{ created_at: string; input: { document_id?: string; document_ids?: string[]; part?: string; parts?: number } }>((from, to) =>
    supabase.from("generation_jobs").select("id, created_at, input").eq("agency_id", agencyId).eq("kind", "library_proposals").eq("status", "succeeded").order("id").range(from, to),
  );
  const seen = new Map<string, { parts: Set<string>; total: number; whole: boolean }>();
  const at = (id: string) => seen.get(id) ?? seen.set(id, { parts: new Set(), total: 0, whole: false }).get(id)!;
  for (const { input } of rows) {
    if (input.document_id && input.part) {
      const d = at(input.document_id);
      d.total = input.parts ?? d.total;
      if (input.part !== OUTLINE) d.parts.add(input.part);
    } else for (const id of input.document_ids ?? []) at(id).whole = true;
  }
  return new Map([...seen].map(([id, d]) => [id, d.whole ? { done: 1, total: 1, finished: true } : { done: Math.min(d.parts.size, d.total), total: d.total, finished: d.parts.size >= d.total }]));
}
