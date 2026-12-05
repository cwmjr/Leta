import type { Metadata } from "next";
import { Suspense } from "react";
import { LawSourcesView } from "@/components/law/library-views";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { requireMembership } from "@/lib/tenant/guards";

export const metadata: Metadata = { title: "Law" };
export const maxDuration = 300;

type Props = PageProps<"/a/[agency]/admin/library/law">;

export default function AgencyLawPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  return <LawSourcesView agency={agency} slug={slug} />;
}
