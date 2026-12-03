import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { InboxIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { listAssignments, listScenarios, listSubmissions, type SubmissionSummary } from "@/lib/scenarios/store";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";

export const metadata: Metadata = { title: "Review" };

export default function ReviewPage({ params }: PageProps<"/a/[agency]/review">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<PageProps<"/a/[agency]/review">, "params">) {
  const { agency: slug } = await params;
  const { agency, membership, user } = await requireMembership(slug, ["admin", "fto"]);
  const [submissions, scenarios, assignments] = await Promise.all([listSubmissions(agency.id), listScenarios(agency.id), listAssignments(agency.id, { archived: true })]);
  // Practice isn't reviewed, and nobody reviews their own work.
  const handedIn = submissions.filter((s) => s.status === "submitted" && s.assignment_id && s.user_id !== user.id);
  const ids = [...new Set(handedIn.map((s) => s.user_id))];
  const supabase = await createClient();
  const { data: people } = ids.length ? await supabase.from("profiles").select("id, full_name, email").in("id", ids) : { data: [] };
  const names = new Map((people ?? []).map((p) => [p.id as string, (p.full_name || p.email) as string]));
  const titles = new Map(scenarios.map((s) => [s.id, s.title]));
  const work = new Map(assignments.map((a) => [a.id, a.title]));
  const waiting = handedIn.filter((s) => s.results === "after_review" && !s.released_at).sort((a, b) => (a.submitted_at ?? "").localeCompare(b.submitted_at ?? ""));
  const done = handedIn.filter((s) => !waiting.includes(s)).sort((a, b) => (b.submitted_at ?? "").localeCompare(a.submitted_at ?? ""));

  const line = (s: SubmissionSummary) => (
    <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
      <div className="min-w-48 flex-1">
        <Link href={`/a/${slug}/review/${s.id}`} className="font-medium hover:underline">
          {names.get(s.user_id) ?? "Someone who has left"}: {titles.get(s.scenario_id) ?? "A deleted scenario"}
        </Link>
        <p className="text-xs text-muted-foreground">
          {work.get(s.assignment_id ?? "") ?? "Assignment"}
          {s.attempt_no > 1 && ` · try ${s.attempt_no}`}
        </p>
      </div>
      {s.late && <Badge variant="outline">Late</Badge>}
      <p className="text-sm text-muted-foreground tabular-nums">{s.grade?.percent != null ? `${Math.round(s.grade.percent)}%${s.grade.waiting ? ` so far, ${s.grade.waiting} to score` : ""}` : s.grade ? `${s.grade.waiting} to score` : "Not scored yet"}</p>
      <p className="w-28 text-right text-sm text-muted-foreground">{s.submitted_at && <LocalDate value={s.submitted_at} />}</p>
    </li>
  );

  return (
    <>
      <PageHeader title="Review" description={membership.role === "fto" ? "Work your trainees have handed in." : "Work trainees have handed in."} />
      <div className="space-y-8">
        {waiting.length === 0 ? (
          <EmptyState icon={InboxIcon} title="Nothing is waiting for you">
            Tests your trainees hand in show up here, already scored where the answers decide it.
          </EmptyState>
        ) : (
          <section className="space-y-2" aria-labelledby="waiting-title">
            <h2 id="waiting-title" className="text-lg font-semibold">
              Trainee hasn&apos;t seen the results yet ({waiting.length})
            </h2>
            <ul className="divide-y rounded-xl border">{waiting.map(line)}</ul>
          </section>
        )}
        {done.length > 0 && (
          <section className="space-y-2" aria-labelledby="done-title">
            <h2 id="done-title" className="text-lg font-semibold">
              Results shown
            </h2>
            <ul className="divide-y rounded-xl border">{done.slice(0, 100).map(line)}</ul>
            {done.length > 100 && <p className="text-xs text-muted-foreground">Only the latest 100 are listed. Older work is under each assignment.</p>}
          </section>
        )}
      </div>
    </>
  );
}
