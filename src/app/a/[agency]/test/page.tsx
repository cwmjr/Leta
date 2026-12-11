import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ClipboardCheckIcon, PlusIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { ResultsNav } from "@/components/shell/results-nav";
import { summarizeRules } from "@/lib/scenarios/rules";
import { listAssignmentItems, listAssignments, listRecipients, listSubmissions } from "@/lib/scenarios/store";
import type { Assignment } from "@/lib/scenarios/types";
import { requireMembership, type AgencyContext } from "@/lib/tenant/guards";
import { hasPassed } from "@/lib/time";
import { isStaffRole } from "@/lib/types";

export const metadata: Metadata = { title: "Assignments" };

export default function TestPage({ params, searchParams }: PageProps<"/a/[agency]/test">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: PageProps<"/a/[agency]/test">) {
  const { agency: slug } = await params;
  const ctx = await requireMembership(slug);
  if (isStaffRole(ctx.membership.role)) return <Manage ctx={ctx} />;
  // A trainee's assignments are on their home page now, and practice and results have pages of their own. Links
  // people already have, in emails say, still land in the right place.
  const { view } = await searchParams;
  redirect(view === "practice" ? `/a/${slug}/learn#practice` : view === "history" ? `/a/${slug}/results` : `/a/${slug}`);
}

// ---------------------------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------------------------
async function Manage({ ctx: { agency, membership } }: { ctx: AgencyContext }) {
  const [assignments, items, recipients, submissions] = await Promise.all([listAssignments(agency.id, { archived: true }), listAssignmentItems(agency.id), listRecipients(agency.id), listSubmissions(agency.id)]);
  const line = (a: Assignment) => {
    const scenarios = items.filter((i) => i.assignment_id === a.id && i.scenario_id).map((i) => i.scenario_id!);
    const people = recipients.get(a.id) ?? [];
    const handedIn = new Set(submissions.filter((s) => s.assignment_id === a.id && s.status === "submitted" && scenarios.includes(s.scenario_id) && people.includes(s.user_id)).map((s) => `${s.user_id}:${s.scenario_id}`)).size;
    const total = scenarios.length * people.length;
    return (
      <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
        <div className="min-w-48 flex-1">
          <Link href={`/a/${agency.slug}/test/assignments/${a.id}`} className="font-medium hover:underline">
            {a.title}
          </Link>
          <p className="text-xs text-muted-foreground">
            {people.length === 1 ? "1 trainee" : `${people.length} trainees`}
            {scenarios.length > 0 && ` · ${scenarios.length === 1 ? "1 scenario" : `${scenarios.length} scenarios`} · ${summarizeRules(a)}`}
          </p>
        </div>
        {total > 0 && (
          <p className="text-sm text-muted-foreground tabular-nums">
            {handedIn} of {total} handed in
          </p>
        )}
        <p className="w-40 text-right text-sm text-muted-foreground">
          {a.due_at ? (
            <>
              {hasPassed(a.due_at) ? "Was due" : "Due"} <LocalDate value={a.due_at} />
            </>
          ) : (
            "No due date"
          )}
        </p>
      </li>
    );
  };
  // FTOs see every assignment's name, but only their own trainees' work.
  const mine = assignments.filter((a) => membership.role === "admin" || recipients.has(a.id) || !a.archived_at);
  const active = mine.filter((a) => !a.archived_at);
  const archived = mine.filter((a) => a.archived_at);
  return (
    <>
      <ResultsNav slug={agency.slug} />
      <PageHeader
        title="Assignments"
        description="Work you've assigned and how trainees are doing."
        actions={
          <Link href={`/a/${agency.slug}/test/assignments/new`} className={buttonVariants({ size: "sm" })}>
            <PlusIcon aria-hidden />
            New assignment
          </Link>
        }
      />
      <div className="space-y-8">
        {active.length === 0 ? (
          <EmptyState icon={ClipboardCheckIcon} title="Nothing Assigned Yet">
            Publish a scenario in the Studio, then assign it to your trainees.
          </EmptyState>
        ) : (
          <ul className="divide-y rounded-xl border">{active.map(line)}</ul>
        )}
        {archived.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-medium">Archived ({archived.length})</summary>
            <ul className="mt-3 divide-y rounded-xl border">{archived.map(line)}</ul>
          </details>
        )}
      </div>
    </>
  );
}
