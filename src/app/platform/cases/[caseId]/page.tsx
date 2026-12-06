import type { Metadata } from "next";
import { Suspense } from "react";
import { CaseView } from "@/components/law/library-views";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { requirePlatformAdmin } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Shared Case" };
export const maxDuration = 300;

type Props = PageProps<"/platform/cases/[caseId]">;

export default function PlatformCasePage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  await requirePlatformAdmin();
  const { caseId } = await params;
  return <CaseView agency={null} slug={null} id={caseId} />;
}
