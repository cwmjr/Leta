import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangleIcon, CheckIcon, FileTextIcon, QuoteIcon, SparklesIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { isAiConfigured } from "@/lib/ai/gateway";
import { formatUsd } from "@/lib/ai/models";
import { getMonthSpend } from "@/lib/ai/usage";
import { PROPOSAL_KIND_LABELS, type ProposalKind } from "@/lib/library/proposals";
import { DOC_TYPE_LABELS, OBJECTIVE_KIND_LABELS, type ObjectiveKind, type StandardsDocType } from "@/lib/library/types";
import { acceptProposal, dismissAllPending, dismissProposal, proposeSetup } from "./actions";
import { RunProposalsForm } from "./run-proposals-form";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "AI setup" };

// Reading a long manual with the model can take a few minutes.
export const maxDuration = 300;

const KIND_ORDER: ProposalKind[] = ["category", "event_tag", "objective", "procedure", "policy_rule", "field_guidance"];

type ProposalRow = {
  id: string;
  kind: ProposalKind;
  title: string;
  payload: Record<string, unknown>;
  source_document_id: string | null;
  source_quote: string;
  quote_verified: boolean;
};

type JobRow = {
  id: string;
  status: "running" | "succeeded" | "failed";
  summary: { total?: number; unverified?: number };
  error: string | null;
  cost_usd: number;
  created_at: string;
  input: { document_ids?: string[] };
};

export default function AiSetupPage({ params }: PageProps<"/a/[agency]/admin/library/ai-setup">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AiSetupContent params={params} />
    </Suspense>
  );
}

function Details({ p, forms }: { p: ProposalRow; forms: Map<string, string> }) {
  const v = p.payload;
  const text = (key: string) => (typeof v[key] === "string" ? (v[key] as string) : "");
  const list = (key: string) => (Array.isArray(v[key]) ? (v[key] as string[]) : []);
  switch (p.kind) {
    case "category":
      return text("description") ? <p>{text("description")}</p> : null;
    case "event_tag":
      return (
        <p>
          <code className="rounded bg-muted px-1 text-xs">{text("key")}</code> {text("description")}
        </p>
      );
    case "objective":
      return (
        <p>
          {OBJECTIVE_KIND_LABELS[text("kind") as ObjectiveKind] ?? text("kind")}
          {text("category_name") && ` · ${text("category_name")}`}
          {text("description") && ` · ${text("description")}`}
        </p>
      );
    case "procedure": {
      const steps = (Array.isArray(v.steps) ? v.steps : []) as { text: string; required: boolean }[];
      return (
        <div className="space-y-1">
          {(text("category_name") || text("description")) && (
            <p>{[text("category_name"), text("description")].filter(Boolean).join(" · ")}</p>
          )}
          <ol className="list-decimal space-y-0.5 pl-5">
            {steps.map((s, i) => (
              <li key={i}>
                {s.text}
                {!s.required && <span className="text-muted-foreground"> (optional)</span>}
              </li>
            ))}
          </ol>
        </div>
      );
    }
    case "policy_rule": {
      const categories = list("category_names");
      const events = list("event_keys").map((k) => k.replace(/_/g, " "));
      const appliesTo = `${categories.length ? `${categories.join(" or ")} calls` : "any call"}${events.length ? ` with ${events.join(" and ")}` : ""}`;
      const requires = [...list("form_ids").map((id) => forms.get(id) ?? "a form"), ...list("procedure_titles")];
      return (
        <div className="space-y-1">
          <p>
            <span className="font-medium">Applies to</span> {appliesTo}. <span className="font-medium">Requires</span>{" "}
            {requires.join(" and ")}.
          </p>
          {text("description") && <p className="text-muted-foreground">{text("description")}</p>}
        </div>
      );
    }
    case "field_guidance":
      return <p>{text("guidance")}</p>;
  }
}

async function AiSetupContent({ params }: Pick<PageProps<"/a/[agency]/admin/library/ai-setup">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const [{ data: docs }, { data: proposals }, { data: jobs }, { data: forms }, spent] = await Promise.all([
    supabase
      .from("standards_documents")
      .select("id, title, doc_type, char_count, ingest_status")
      .eq("agency_id", agency.id)
      .order("title"),
    supabase
      .from("ai_proposals")
      .select("id, kind, title, payload, source_document_id, source_quote, quote_verified")
      .eq("agency_id", agency.id)
      .eq("status", "pending")
      .order("created_at"),
    supabase
      .from("generation_jobs")
      .select("id, status, summary, error, cost_usd, created_at, input")
      .eq("agency_id", agency.id)
      .eq("kind", "library_proposals")
      .order("created_at", { ascending: false })
      .limit(5),
    supabase.from("department_forms").select("id, name").eq("agency_id", agency.id),
    getMonthSpend(agency.id),
  ]);

  const allDocs = docs ?? [];
  const ready = allDocs.filter((d) => d.ingest_status === "ready");
  const docTitles = new Map(allDocs.map((d) => [d.id, d.title as string]));
  const formNames = new Map((forms ?? []).map((f) => [f.id, f.name as string]));
  const pending = (proposals ?? []) as ProposalRow[];
  const aiReady = isAiConfigured();

  return (
    <>
      <PageHeader
        title="AI setup"
        description="AI reads your indexed documents and proposes categories, events, objectives, procedures, policy rules and form guidance. Each proposal quotes the passage it's based on. Nothing changes in your library until you accept it."
        actions={
          <p className="text-sm text-muted-foreground">
            AI this month: {formatUsd(spent)} of {formatUsd(Number(agency.ai_monthly_budget_usd))}
          </p>
        }
      />
      <div className="space-y-8">
        {!aiReady ? (
          <EmptyState icon={SparklesIcon} title="AI isn't connected yet">
            Your platform administrator needs to connect AI Gateway before AI setup can run.
          </EmptyState>
        ) : ready.length === 0 ? (
          <EmptyState icon={FileTextIcon} title="Index a document first">
            Upload your policy manual or procedures on the{" "}
            <Link className="underline" href={`/a/${slug}/admin/library/documents`}>
              Documents
            </Link>{" "}
            page. Each one is indexed when it uploads.
          </EmptyState>
        ) : (
          <RunProposalsForm
            run={proposeSetup.bind(null, slug)}
            documents={ready.map((d) => ({
              id: d.id,
              title: d.title,
              char_count: d.char_count,
              doc_type_label: DOC_TYPE_LABELS[d.doc_type as StandardsDocType],
            }))}
          />
        )}

        {pending.length > 0 && (
          <section className="space-y-6" aria-labelledby="pending-title">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="pending-title" className="text-lg font-semibold">
                To review ({pending.length})
              </h2>
              <ConfirmActionButton
                label="Dismiss all proposals"
                confirm={`Dismiss all ${pending.length} proposals? You can run AI setup again later.`}
                action={dismissAllPending.bind(null, slug)}
                variant="ghost"
              >
                Dismiss all
              </ConfirmActionButton>
            </div>
            <p className="text-sm text-muted-foreground">
              Accept categories and events before the objectives, procedures and rules that use them. Everything you accept can be edited
              afterwards on its own page.
            </p>
            {KIND_ORDER.map((kind) => {
              const items = pending.filter((p) => p.kind === kind);
              if (items.length === 0) return null;
              return (
                <div key={kind} className="space-y-2">
                  <h3 className="text-sm font-medium text-muted-foreground">{PROPOSAL_KIND_LABELS[kind]}</h3>
                  <ul className="space-y-2">
                    {items.map((p) => (
                      <li key={p.id} className="space-y-2 rounded-xl border bg-card p-4 text-sm">
                        <div className="flex flex-wrap items-start gap-2">
                          <p className="min-w-0 flex-1 font-medium">{p.title}</p>
                          <ConfirmActionButton label={`Accept ${p.title}`} action={acceptProposal.bind(null, slug, p.id)} variant="default">
                            <CheckIcon aria-hidden />
                            Accept
                          </ConfirmActionButton>
                          <ConfirmActionButton label={`Dismiss ${p.title}`} action={dismissProposal.bind(null, slug, p.id)} variant="ghost">
                            Dismiss
                          </ConfirmActionButton>
                        </div>
                        <Details p={p} forms={formNames} />
                        {p.source_quote && (
                          <figure className="rounded-lg border-l-2 bg-muted/40 py-2 pr-2 pl-3">
                            <blockquote className="flex gap-2 text-muted-foreground">
                              <QuoteIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                              <span>{p.source_quote}</span>
                            </blockquote>
                            <figcaption className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              {p.source_document_id ? docTitles.get(p.source_document_id) ?? "Deleted document" : "No document cited"}
                              {!p.quote_verified && (
                                <Badge variant="destructive">
                                  <AlertTriangleIcon aria-hidden />
                                  Quote not found in the document — check it before accepting
                                </Badge>
                              )}
                            </figcaption>
                          </figure>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </section>
        )}

        {(jobs ?? []).length > 0 && (
          <section className="space-y-2" aria-labelledby="runs-title">
            <h2 id="runs-title" className="text-sm font-medium text-muted-foreground">
              Recent runs
            </h2>
            <ul className="divide-y rounded-xl border text-sm">
              {((jobs ?? []) as JobRow[]).map((j) => (
                <li key={j.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
                  <span className="min-w-0 flex-1">
                    {new Date(j.created_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} ·{" "}
                    {(j.input.document_ids ?? []).map((id) => docTitles.get(id) ?? "deleted document").join(", ")}
                  </span>
                  {j.status === "succeeded" && (
                    <span className="text-muted-foreground">
                      {j.summary.total ?? 0} proposed
                      {j.summary.unverified ? ` · ${j.summary.unverified} with unconfirmed quotes` : ""}
                    </span>
                  )}
                  {j.status === "failed" && <Badge variant="destructive">Failed</Badge>}
                  {j.status === "running" && <Badge variant="secondary">Running</Badge>}
                  <span className="text-muted-foreground">{formatUsd(Number(j.cost_usd))}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
