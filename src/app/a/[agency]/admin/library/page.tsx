import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SparklesIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { AiBudget } from "@/components/insights/ai-budget";
import { LibrarySections } from "@/components/library/library-sections";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { formatUsd } from "@/lib/ai/models";
import { getMonthSpend } from "@/lib/ai/usage";
import { PROPOSAL_ORDER, type ProposalKind } from "@/lib/library/proposals";
import { DOC_TYPE_LABELS, type StandardsDocType } from "@/lib/library/types";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { dismissAllPending, proposeSetup } from "./proposal-actions";
import { RunProposalsForm } from "./run-proposals-form";

export const metadata: Metadata = { title: "Library" };

// Reading a long manual with the model can take a few minutes.
export const maxDuration = 300;

/** "1 event", "9 objectives". */
const KIND_WORDS: Record<ProposalKind, [string, string]> = {
  category: ["category", "categories"],
  event_tag: ["event", "events"],
  objective: ["objective", "objectives"],
  procedure: ["procedure", "procedures"],
  policy_rule: ["policy rule", "policy rules"],
  field_guidance: ["note on a form cell", "notes on form cells"],
};
const kinds = (kind: ProposalKind, n: number) => `${n} ${KIND_WORDS[kind][n === 1 ? 0 : 1]}`;
type JobRow = { id: string; status: "running" | "succeeded" | "failed"; summary: { total?: number; unverified?: number }; cost_usd: number; created_at: string; input: { document_ids?: string[] } };

export default function LibraryOverview({ params }: PageProps<"/a/[agency]/admin/library">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LibraryOverviewContent params={params} />
    </Suspense>
  );
}

async function LibraryOverviewContent({ params }: Pick<PageProps<"/a/[agency]/admin/library">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();

  const head = { count: "exact", head: true } as const;
  const counted = async (query: PromiseLike<{ count: number | null }>) => (await query).count ?? 0;
  const [{ data: docs }, { data: proposals }, { data: jobs }, spent, statutes, cases, forms, procedures, reportTypes, footage, categories, objectives, rules] = await Promise.all([
    supabase.from("standards_documents").select("id, title, doc_type, char_count, ingest_status").eq("agency_id", agency.id).order("title"),
    supabase.from("ai_proposals").select("kind").eq("agency_id", agency.id).eq("status", "pending"),
    supabase.from("generation_jobs").select("id, status, summary, cost_usd, created_at, input").eq("agency_id", agency.id).eq("kind", "library_proposals").order("created_at", { ascending: false }).limit(3),
    getMonthSpend(agency.id),
    counted(supabase.from("agency_training_statutes").select("id", head).eq("agency_id", agency.id)),
    counted(supabase.from("agency_training_cases").select("id", head).eq("agency_id", agency.id)),
    counted(supabase.from("department_forms").select("id", head).eq("agency_id", agency.id)),
    counted(supabase.from("procedures").select("id", head).eq("agency_id", agency.id)),
    counted(supabase.from("report_types").select("id", head).eq("agency_id", agency.id).is("archived_at", null)),
    counted(supabase.from("video_assets").select("id", head).eq("agency_id", agency.id)),
    counted(supabase.from("categories").select("id", head).eq("agency_id", agency.id).is("archived_at", null)),
    counted(supabase.from("objectives").select("id", head).eq("agency_id", agency.id)),
    counted(supabase.from("policy_rules").select("id", head).eq("agency_id", agency.id)),
  ]);
  const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  // What's in each section, in words, or null when it's empty.
  const holds: Record<string, string | null> = {
    "/documents": (docs ?? []).length ? n((docs ?? []).length, "document") : null,
    "/training-set": statutes + cases ? [statutes && n(statutes, "statute"), cases && n(cases, "case")].filter(Boolean).join(", ") : null,
    "/forms": forms ? n(forms, "form") : null,
    "/procedures": procedures ? n(procedures, "procedure") : null,
    "/report-types": reportTypes ? n(reportTypes, "report type") : null,
    "/footage": footage ? n(footage, "video") : null,
    "/categories": categories ? n(categories, "category", "categories") : null,
    "/objectives": objectives ? n(objectives, "objective") : null,
    "/policy-rules": rules ? n(rules, "rule") : null,
  };

  const base = `/a/${slug}/admin/library`;
  const allDocs = docs ?? [];
  const ready = allDocs.filter((d) => d.ingest_status === "ready");
  const docTitles = new Map(allDocs.map((d) => [d.id as string, d.title as string]));
  // Waiting proposals, by kind, in the order they're accepted.
  const waiting = new Map<ProposalKind, number>();
  for (const { kind } of (proposals ?? []) as { kind: ProposalKind }[]) waiting.set(kind, (waiting.get(kind) ?? 0) + 1);
  const waitingKinds = PROPOSAL_ORDER.filter((k) => waiting.has(k));
  const pendingTotal = proposals?.length ?? 0;

  return (
    <>
      <PageHeader title="Library" description="The documents, forms and law your agency trains on." />
      <div className="space-y-8">
        <div className="flex flex-wrap gap-2">
          <Link href={`${base}/documents`} className={buttonVariants({ size: "sm" })}>Upload a document</Link>
          <Link href={`${base}/training-set`} className={buttonVariants({ variant: "outline", size: "sm" })}>Choose statutes and cases</Link>
        </div>


        <section aria-labelledby="ai-setup-title" className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 id="ai-setup-title" className="flex items-center gap-2 text-lg font-semibold">
                <SparklesIcon className="size-4 text-primary" aria-hidden />
                Let AI Set Things Up
              </h2>
              <p className="max-w-2xl text-sm text-muted-foreground">
                AI reads your documents and suggests categories, events, objectives, procedures, policy rules and guidance for form cells. Each suggestion waits on the page it belongs to, with the passage it&apos;s based on, until you accept or dismiss it.
              </p>
            </div>
            <AiBudget agency={agency} spent={spent} />
          </div>

          {pendingTotal > 0 && (
            <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <p className="flex-1 font-medium">{pendingTotal === 1 ? "1 suggestion is waiting" : `${pendingTotal} suggestions are waiting`}</p>
                <ConfirmActionButton label="Dismiss all suggestions" confirm={`Dismiss All ${pendingTotal} Suggestions? You can ask AI for new ones later.`} action={dismissAllPending.bind(null, slug)} variant="ghost">
                  Dismiss all
                </ConfirmActionButton>
              </div>
              <p className="text-muted-foreground">{waitingKinds.map((k) => kinds(k, waiting.get(k) ?? 0)).join(", ")}.</p>
              <Link href={`${base}/suggestions`} className={buttonVariants({ size: "sm" })}>
                Review them
              </Link>
            </div>
          )}

          {!isAiConfigured() ? (
            <p className="text-sm text-muted-foreground">AI isn&apos;t connected yet. Your platform administrator connects AI Gateway first.</p>
          ) : ready.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Upload your policy manual or procedures on the{" "}
              <Link className="underline" href={`${base}/documents`}>
                Documents
              </Link>{" "}
              page first. Each one is read when it uploads.
            </p>
          ) : (
            <RunProposalsForm
              run={proposeSetup.bind(null, slug)}
              documents={ready.map((d) => ({ id: d.id, title: d.title, char_count: d.char_count, doc_type_label: DOC_TYPE_LABELS[d.doc_type as StandardsDocType] }))}
            />
          )}

          {(jobs ?? []).length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">Recent Runs</summary>
              <ul className="mt-2 divide-y rounded-xl border">
                {((jobs ?? []) as JobRow[]).map((j) => (
                  <li key={j.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
                    <span className="min-w-0 flex-1">
                      {new Date(j.created_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })} · {(j.input.document_ids ?? []).map((id) => docTitles.get(id) ?? "deleted document").join(", ")}
                    </span>
                    {j.status === "succeeded" && (
                      <span className="text-muted-foreground">
                        {j.summary.total ?? 0} suggested{j.summary.unverified ? ` · ${j.summary.unverified} with quotes not found` : ""}
                      </span>
                    )}
                    {j.status === "failed" && <Badge variant="destructive">Failed</Badge>}
                    {j.status === "running" && <Badge variant="secondary">Running</Badge>}
                    <span className="text-muted-foreground">{formatUsd(Number(j.cost_usd))}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        <LibrarySections base={base} holds={holds} />
      </div>
    </>
  );
}
