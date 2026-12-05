import type { Metadata } from "next";
import { Suspense } from "react";
import { CasesView } from "@/components/law/library-views";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { trainingIds } from "@/lib/law/training";
import { requireMembership } from "@/lib/tenant/guards";

export const metadata: Metadata = { title: "Cases" };
export const maxDuration = 300;

type Props = PageProps<"/a/[agency]/admin/library/cases">;

export default function AgencyCasesPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  return <CasesView agency={agency} slug={slug} training={await trainingIds(agency.id)} />;
}
