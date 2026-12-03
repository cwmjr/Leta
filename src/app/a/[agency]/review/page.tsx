import type { Metadata } from "next";
import { InboxIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Review" };

export default function ReviewPage({ params }: PageProps<"/a/[agency]/review">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ReviewPageContent params={params} />
    </Suspense>
  );
}

async function ReviewPageContent({ params }: Pick<PageProps<"/a/[agency]/review">, "params">) {
  const { agency: slug } = await params;
  await requireMembership(slug, ["admin", "fto"]);
  return (
    <>
      <PageHeader title="Review" description="Submissions waiting for your grading." />
      <EmptyState icon={InboxIcon} title="Your review queue is empty">
        Submitted tests from your trainees will land here with auto-flags and AI-suggested scores.
      </EmptyState>
    </>
  );
}
