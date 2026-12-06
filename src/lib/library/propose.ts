import "server-only";
import { generateText, Output } from "ai";
import type { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { AiNotConfiguredError, gatewayOptions, isAiConfigured } from "@/lib/ai/gateway";
import { finishJob, startJob } from "@/lib/ai/jobs";
import { MODELS } from "@/lib/ai/models";
import { assertWithinBudget, recordUsage, reportedCost } from "@/lib/ai/usage";
import {
  MAX_PROPOSAL_CHARS,
  buildProposalRows,
  describeLibrary,
  estimateProposalCost,
  proposalOutputSchema,
  type LibraryContext,
  type ProposalKind,
} from "./proposals";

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
- Never include personal information about real people.`;

async function loadContext(supabase: Db, agencyId: string, documentIds: string[]): Promise<LibraryContext> {
  const [docs, chunks, categories, events, objectives, procedures, rules, forms] = await Promise.all([
    supabase.from("standards_documents").select("id, title, ingest_status").eq("agency_id", agencyId).in("id", documentIds),
    fetchAll<{ document_id: string; ordinal: number; content: string; page_from: number | null }>((from, to) =>
      supabase
        .from("standards_chunks")
        .select("document_id, ordinal, content, page_from")
        .eq("agency_id", agencyId)
        .in("document_id", documentIds)
        .order("document_id")
        .order("ordinal")
        .range(from, to),
    ),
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
  ]);

  const ready = (docs.data ?? []).filter((d) => d.ingest_status === "ready");
  if (ready.length === 0) throw new ProposalInputError("Choose at least one indexed document.");

  // Rebuild each document's text from its sections, marking where pages start.
  const text = new Map<string, string[]>();
  const lastPage = new Map<string, number | null>();
  for (const c of chunks) {
    const parts = text.get(c.document_id) ?? [];
    if (c.page_from != null && c.page_from !== lastPage.get(c.document_id)) parts.push(`[page ${c.page_from}]`);
    lastPage.set(c.document_id, c.page_from);
    parts.push(c.content);
    text.set(c.document_id, parts);
  }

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

  return {
    documents: ready.map((d) => ({ id: d.id, title: d.title, text: (text.get(d.id) ?? []).join("\n\n") })),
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
  };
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
    throw new ProposalInputError("Those documents are too long to read in one run. Choose fewer, for example one manual at a time.");
  }
  await assertWithinBudget(agency, estimateProposalCost(chars));

  const jobId = await startJob(supabase, {
    agencyId: agency.id,
    userId,
    kind: "library_proposals",
    model: MODELS.libraryProposals,
    input: { document_ids: ctx.documents.map((d) => d.id), chars },
  });

  let costUsd = 0;
  try {
    const result = await generateText({
      model: MODELS.libraryProposals,
      instructions: SYSTEM,
      output: Output.object({ schema: proposalOutputSchema }),
      prompt: `Agency: ${agency.name}\n\n${describeLibrary(ctx)}\n\nPropose the library setup these documents support.`,
      maxOutputTokens: 32_000,
      providerOptions: gatewayOptions({ userId, agencyId: agency.id, feature: "library_proposals" }),
    });
    costUsd = await recordUsage({
      agencyId: agency.id,
      userId,
      feature: "library_proposals",
      model: MODELS.libraryProposals,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      cacheReadTokens: result.usage.inputTokenDetails.cacheReadTokens,
      cacheWriteTokens: result.usage.inputTokenDetails.cacheWriteTokens,
      reportedCostUsd: reportedCost(result.providerMetadata),
      jobId,
    });

    const rows = buildProposalRows(result.output, ctx);
    if (rows.length) {
      const { error } = await supabase.from("ai_proposals").insert(rows.map((r) => ({ ...r, agency_id: agency.id, job_id: jobId })));
      if (error) throw new Error(`Couldn't save proposals: ${error.message}`);
    }
    const counts: Partial<Record<ProposalKind, number>> = {};
    for (const r of rows) counts[r.kind] = (counts[r.kind] ?? 0) + 1;
    await finishJob(supabase, jobId, { ok: true, costUsd, summary: { ...counts, total: rows.length, unverified: rows.filter((r) => !r.quote_verified).length } });
    return { jobId, counts, total: rows.length, costUsd };
  } catch (error) {
    await finishJob(supabase, jobId, { ok: false, costUsd, error: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}
