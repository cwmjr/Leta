import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { InboxIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { ADMIN_STEPS_IN_AFTER_DAYS, reviewQueue } from "@/lib/scenarios/review";
import { listAssignments, listPairings, listScenarios, listSubmissions, peopleNames, type SubmissionSummary } from "@/lib/scenarios/store";
import { requireMembership } from "@/lib/tenant/guards";
import { nowIso } from "@/lib/time";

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
  const isAdmin = membership.role === "admin";
  const [submissions, scenarios, assignments, pairings] = await Promise.all([listSubmissions(agency.id), listScenarios(agency.id), listAssignments(agency.id, { archived: true }), isAdmin ? listPairings(agency.id) : new Map<string, string[]>()]);
  // Nobody reviews their own work.
  const queue = reviewQueue(submissions.filter((s) => s.user_id !== user.id), pairings, isAdmin ? { userId: user.id } : null, Date.parse(nowIso()));
  const listed = [...queue.mine, ...queue.withFto, ...queue.returned, ...queue.done];
  const names = await peopleNames([...listed.map((s) => s.user_id), ...queue.withFto.flatMap((s) => pairings.get(s.user_id) ?? [])]);
  const titles = new Map(scenarios.map((s) => [s.id, s.title]));
  const work = new Map(assignments.map((a) => [a.id, a.title]));

  const line = (s: SubmissionSummary) => (
    <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
      <div className="min-w-48 flex-1">
        <Link href={`/a/${slug}/review/${s.id}`} className="font-medium hover:underline">
          {names.get(s.user_id) ?? "Someone who has left"}: {titles.get(s.scenario_id) ?? "A deleted scenario"}
        </Link>
        <p className="text-xs text-muted-foreground">
          {work.get(s.assignment_id ?? "") ?? "Assignment"}
          {s.attempt_no > 1 && ` · try ${s.attempt_no}`}
          {queue.withFto.includes(s) && ` · with ${(pairings.get(s.user_id) ?? []).map((id) => names.get(id) ?? "an FTO").join(" and ")}`}
        </p>
      </div>
      {s.late && <Badge variant="outline">Late</Badge>}
      {s.handIns > 1 && <Badge variant="outline">Changed</Badge>}
      <p className="text-sm text-muted-foreground tabular-nums">{s.grade?.percent != null ? `${Math.round(s.grade.percent)}%${s.grade.waiting ? ` so far, ${s.grade.waiting} to score` : ""}` : s.grade ? `${s.grade.waiting} to score` : "Not scored yet"}</p>
      <p className="w-28 text-right text-sm text-muted-foreground">
        <LocalDate value={s.submitted_at ?? s.returned_at ?? s.started_at} />
      </p>
    </li>
  );
  const section = (id: string, title: string, note: string, items: SubmissionSummary[]) =>
    items.length > 0 && (
      <section className="space-y-2" aria-labelledby={id}>
        <div>
          <h2 id={id} className="text-lg font-semibold">
            {title} ({items.length})
          </h2>
          {note && <p className="text-sm text-muted-foreground">{note}</p>}
        </div>
        <ul className="divide-y rounded-xl border">{items.slice(0, 100).map(line)}</ul>
        {items.length > 100 && <p className="text-xs text-muted-foreground">Only 100 are listed. The rest are under each assignment.</p>}
      </section>
    );

  return (
    <>
      <PageHeader title="Review" actions={isAdmin && (
        <Link href={`/a/${slug}/trainees/reviews`} className="text-sm underline underline-offset-4">Review times</Link>
      )} />
      <div className="space-y-8">
        {queue.mine.length === 0 ? (
          <EmptyState icon={InboxIcon} title="Nothing is waiting for you">
            {isAdmin
              ? `Tests from trainees without an FTO show up here, and ones that have waited more than ${ADMIN_STEPS_IN_AFTER_DAYS} days.`
              : "Tests your trainees hand in show up here, already scored where the answers decide it."}
          </EmptyState>
        ) : (
          section("mine-title", "Needs your review", isAdmin ? `From trainees without an FTO, or waiting more than ${ADMIN_STEPS_IN_AFTER_DAYS} days.` : "", queue.mine)
        )}
        {section("fto-title", "With their FTO", "You can review these too.", queue.withFto)}
        {queue.returned.length + queue.done.length > 0 && (
          <details className="rounded-xl border px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium">Review history ({queue.returned.length + queue.done.length})</summary>
            <div className="mt-4 space-y-5">
              {section("returned-title", "Returned for changes", "", queue.returned)}
              {section("done-title", "Results released", "", queue.done)}
            </div>
          </details>
        )}
      </div>
    </>
  );
}
