import type { Metadata } from "next";
import { ClipboardCheckIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Test" };

export default function TestPage({ params }: PageProps<"/a/[agency]/test">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TestPageContent params={params} />
    </Suspense>
  );
}

async function TestPageContent({ params }: Pick<PageProps<"/a/[agency]/test">, "params">) {
  const { agency: slug } = await params;
  await requireMembership(slug);
  return (
    <>
      <PageHeader title="Test" description="Scenarios assigned to you, and your results." />
      <EmptyState icon={ClipboardCheckIcon} title="Nothing assigned yet">
        Your FTO or agency admin will assign scenarios here. You&apos;ll see due dates, your
        submissions and feedback.
      </EmptyState>
    </>
  );
}
