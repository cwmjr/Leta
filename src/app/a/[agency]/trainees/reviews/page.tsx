import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HourglassIcon } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Stats } from "@/components/insights/figures";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { count } from "@/lib/insights/mastery";
import { getReviewSpeed } from "@/lib/insights/store";
import { waitingByReviewer, waitText } from "@/lib/insights/waiting";
import { ADMIN_STEPS_IN_AFTER_DAYS } from "@/lib/scenarios/review";
import { listPairings, listSubmissions, peopleNames } from "@/lib/scenarios/store";
import { requireMembership } from "@/lib/tenant/guards";
import { nowIso } from "@/lib/time";

export const metadata: Metadata = { title: "Review times" };

export default function ReviewsPage({ params }: PageProps<"/a/[agency]/trainees/reviews">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<PageProps<"/a/[agency]/trainees/reviews">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const [speed, submissions, pairings] = await Promise.all([getReviewSpeed(agency.id), listSubmissions(agency.id), listPairings(agency.id)]);
  const waiting = waitingByReviewer(submissions, pairings, Date.parse(nowIso()));
  const ids = [...new Set([...speed.map((s) => s.user_id), ...waiting.byReviewer.keys()])];
  const names = await peopleNames(ids);
  const rows = ids
    .map((id) => ({ id, name: names.get(id) ?? "Someone who has left", done: speed.find((s) => s.user_id === id), open: waiting.byReviewer.get(id) }))
    .sort((a, b) => (b.open?.longest ?? 0) - (a.open?.longest ?? 0) || a.name.localeCompare(b.name));

  return (
    <>
      <PageHeader title="Review times" description="How long tests wait to be reviewed, and who reviews them." />
      <div className="space-y-6">
        <Stats
          className="sm:grid-cols-3 lg:grid-cols-3"
          items={[
            { label: "Waiting now", value: String(waiting.total), href: `/a/${slug}/review` },
            { label: "Longest wait", value: waiting.total ? waitText(waiting.longest) : "–", note: `After ${ADMIN_STEPS_IN_AFTER_DAYS} days a test goes to admins too` },
            { label: "Without an FTO", value: String(waiting.unpaired), note: "These go to admins" },
          ]}
        />
        {rows.length === 0 ? (
          <EmptyState icon={HourglassIcon} title="No reviews yet">
            Once tests with results after review are handed in, this shows who they&apos;re waiting for and how long each reviewer takes.
          </EmptyState>
        ) : (
          <div className="overflow-hidden rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Reviewer</TableHead>
                  <TableHead className="text-right">Waiting for them</TableHead>
                  <TableHead className="text-right">Longest wait</TableHead>
                  <TableHead className="text-right">Usual time</TableHead>
                  <TableHead className="text-right">Past 90 days</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{r.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.open?.count ?? 0}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.open ? waitText(r.open.longest) : "–"}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.done ? waitText(Number(r.done.median_hours)) : "–"}</TableCell>
                    <TableCell className="text-right">{r.done ? [r.done.approved && `${r.done.approved} approved`, r.done.returned && `${r.done.returned} sent back`].filter(Boolean).join(", ") : "None"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          &ldquo;Usual time&rdquo; is the middle of their times from hand-in to decision. A trainee with several FTOs counts for each of them. {waiting.total > 0 && <Link href={`/a/${slug}/review`} className="underline">See the {count(waiting.total, "test")} waiting</Link>}
        </p>
      </div>
    </>
  );
}
