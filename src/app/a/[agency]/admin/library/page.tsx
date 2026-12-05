import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import {
  ClipboardListIcon,
  FileTextIcon,
  FolderTreeIcon,
  ListChecksIcon,
  NotebookPenIcon,
  ScaleIcon,
  SparklesIcon,
  TargetIcon,
  VideoIcon,
  BookMarkedIcon,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { AiBudget } from "@/components/insights/ai-budget";
import { PROPOSAL_PAGES } from "@/components/library/ai-proposals";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { formatUsd } from "@/lib/ai/models";
import { getMonthSpend } from "@/lib/ai/usage";
import type { ProposalKind } from "@/lib/library/proposals";
import { DOC_TYPE_LABELS, type StandardsDocType } from "@/lib/library/types";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { dismissAllPending, proposeSetup } from "./proposal-actions";
import { RunProposalsForm } from "./run-proposals-form";

export const metadata: Metadata = { title: "Library" };

// Reading a long manual with the model can take a few minutes.
export const maxDuration = 300;

type Card = { href: string; icon: LucideIcon; title: string; count: number; text: string };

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

function Group({ title, cards }: { title: string; cards: Card[] }) {
  return (
    <section className="space-y-3" aria-label={title}>
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((c) => (
          <Link key={c.href} href={c.href} className="group flex flex-col gap-2 rounded-xl border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-muted/40">
            <div className="flex items-center gap-2">
              <c.icon className="size-4 text-primary" aria-hidden />
              <span className="font-medium">{c.title}</span>
              <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">{c.count}</span>
            </div>
            <p className="text-sm text-muted-foreground">{c.text}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}

async function LibraryOverviewContent({ params }: Pick<PageProps<"/a/[agency]/admin/library">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();

  const count = async (table: string) => {
    const { count } = await supabase.from(table).select("agency_id", { count: "exact", head: true }).eq("agency_id", agency.id);
    return count ?? 0;
  };
  const [forms, procedures, reportTypes, footage, rules, categories, objectives, statutes, cases, { data: docs }, { data: proposals }, { data: jobs }, spent] = await Promise.all([
    count("department_forms"),
    count("procedures"),
    count("report_types"),
    count("video_assets"),
    count("policy_rules"),
    count("categories"),
    count("objectives"),
    count("agency_training_statutes"),
    count("agency_training_cases"),
    supabase.from("standards_documents").select("id, title, doc_type, char_count, ingest_status").eq("agency_id", agency.id).order("title"),
    supabase.from("ai_proposals").select("kind").eq("agency_id", agency.id).eq("status", "pending"),
    supabase.from("generation_jobs").select("id, status, summary, cost_usd, created_at, input").eq("agency_id", agency.id).eq("kind", "library_proposals").order("created_at", { ascending: false }).limit(3),
    getMonthSpend(agency.id),
  ]);

  const base = `/a/${slug}/admin/library`;
  const allDocs = docs ?? [];
  const ready = allDocs.filter((d) => d.ingest_status === "ready");
  const docTitles = new Map(allDocs.map((d) => [d.id as string, d.title as string]));
  // Waiting proposals, by the page where they're accepted.
  const waiting = new Map<string, { label: string; kinds: Map<ProposalKind, number> }>();
  for (const { kind } of (proposals ?? []) as { kind: ProposalKind }[]) {
    const page = PROPOSAL_PAGES[kind];
    const entry = waiting.get(page.path) ?? { label: page.label, kinds: new Map() };
    entry.kinds.set(kind, (entry.kinds.get(kind) ?? 0) + 1);
    waiting.set(page.path, entry);
  }
  const pendingTotal = proposals?.length ?? 0;

  return (
    <>
      <PageHeader title="Library" description="Your agency's policy, forms and the law you train on. Lessons, scenarios, scoring and the tutor all work from what's here, and it's private to your agency." />
      <div className="space-y-10">
        <Group
          title="Policy and forms"
          cards={[
            { href: `${base}/documents`, icon: FileTextIcon, title: "Documents", count: allDocs.length, text: "Your report manual, policies and procedures. Everything AI writes is based on them." },
            { href: `${base}/forms`, icon: ClipboardListIcon, title: "Forms", count: forms, text: "Your blank forms, turned into fillable copies that trainees are scored on." },
            { href: `${base}/procedures`, icon: ListChecksIcon, title: "Procedures", count: procedures, text: "Step-by-step procedures trainees learn and are tested on." },
            { href: `${base}/report-types`, icon: NotebookPenIcon, title: "Report types", count: reportTypes, text: "The reports your officers write, with their sections and what each is scored on." },
            { href: `${base}/footage`, icon: VideoIcon, title: "Footage", count: footage, text: "Your own training videos for scenarios, with a record of who watched them." },
          ]}
        />
        <Group
          title="Law"
          cards={[
            { href: `${base}/training-set`, icon: BookMarkedIcon, title: "Statutes and cases", count: statutes + cases, text: "What your lessons, scenarios and tutor use. Choose sections from the state's codes, add your ordinances and cases, and check the elements." },
          ]}
        />
        <Group
          title="How training is organized"
          cards={[
            { href: `${base}/categories`, icon: FolderTreeIcon, title: "Categories and events", count: categories, text: "Call types such as Domestic Violence or DUI, and events like an arrest or impound that your policy cares about." },
            { href: `${base}/objectives`, icon: TargetIcon, title: "Objectives", count: objectives, text: "What trainees must be able to do. Lessons teach them and scenarios test them." },
            { href: `${base}/policy-rules`, icon: ScaleIcon, title: "Policy rules", count: rules, text: "Which forms and procedures a situation requires, such as the storage form after an impound." },
          ]}
        />

        <section aria-labelledby="ai-setup-title" className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 id="ai-setup-title" className="flex items-center gap-2 text-lg font-semibold">
                <SparklesIcon className="size-4 text-primary" aria-hidden />
                Let AI set things up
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
                <ConfirmActionButton label="Dismiss all suggestions" confirm={`Dismiss all ${pendingTotal} suggestions? You can have AI suggest again later.`} action={dismissAllPending.bind(null, slug)} variant="ghost">
                  Dismiss all
                </ConfirmActionButton>
              </div>
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {[...waiting].map(([path, w]) => (
                  <li key={path}>
                    <Link href={`${base}${path}`} className="underline">
                      {w.label}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      ({[...w.kinds].map(([k, n]) => kinds(k, n)).join(", ")})
                    </span>
                  </li>
                ))}
              </ul>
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
              <summary className="cursor-pointer text-muted-foreground">Recent runs</summary>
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
      </div>
    </>
  );
}
