import type { Metadata } from "next";
import { Suspense } from "react";
import { LawSourceView } from "@/components/law/library-views";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { requirePlatformAdmin } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Shared law" };
export const maxDuration = 300;

type Props = PageProps<"/platform/law/[sourceId]">;

export default function PlatformLawSourcePage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  await requirePlatformAdmin();
  const { sourceId } = await params;
  return <LawSourceView agency={null} slug={null} id={sourceId} />;
}
