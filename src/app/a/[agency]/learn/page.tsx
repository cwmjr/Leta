import type { Metadata } from "next";
import { BookOpenCheckIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Learn" };

export default function LearnPage({ params }: PageProps<"/a/[agency]/learn">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LearnPageContent params={params} />
    </Suspense>
  );
}

async function LearnPageContent({ params }: Pick<PageProps<"/a/[agency]/learn">, "params">) {
  const { agency: slug } = await params;
  await requireMembership(slug);
  return (
    <>
      <PageHeader
        title="Learn"
        description="Lessons on report writing, forms, procedure, statutes and case law."
      />
      <EmptyState icon={BookOpenCheckIcon} title="No modules published yet">
        When your agency publishes training modules, they&apos;ll appear here, grouped by category.
      </EmptyState>
    </>
  );
}
