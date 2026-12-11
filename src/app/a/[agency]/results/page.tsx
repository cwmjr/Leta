import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { ResultsView } from "@/components/training/results-view";
import { getTrainingReport } from "@/lib/insights/store";
import { myWork } from "@/lib/scenarios/assignments";
import { requireMembership } from "@/lib/tenant/guards";
import { isStaffRole } from "@/lib/types";

export const metadata: Metadata = { title: "Results" };

export default function ResultsPage({ params }: PageProps<"/a/[agency]/results">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

/** What a trainee has handed in, with the feedback on each, how they're doing by skill, and finished assignments. */
async function Content({ params }: Pick<PageProps<"/a/[agency]/results">, "params">) {
  const { agency: slug } = await params;
  const { agency, membership, user } = await requireMembership(slug);
  // Staff see everyone's under Trainees.
  if (isStaffRole(membership.role)) redirect(`/a/${slug}/trainees/results`);
  const [{ assigned, practice }, report] = await Promise.all([myWork(agency.id, user.id), getTrainingReport(agency.id, { userId: user.id })]);
  return <ResultsView slug={agency.slug} assigned={assigned} practice={practice} report={report} />;
}
