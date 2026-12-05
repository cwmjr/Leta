import type { Metadata } from "next";
import { Suspense } from "react";
import { LawSourceView } from "@/components/law/library-views";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { trainingIds } from "@/lib/law/training";
import { requireMembership } from "@/lib/tenant/guards";
import { addStatutes } from "../../training-set/actions";

export const metadata: Metadata = { title: "Law" };
export const maxDuration = 300;

type Props = PageProps<"/a/[agency]/admin/library/law/[sourceId]">;

export default function AgencyLawSourcePage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, sourceId } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  return <LawSourceView agency={agency} slug={slug} id={sourceId} training={await trainingIds(agency.id)} addToTraining={addStatutes.bind(null, slug)} />;
}
