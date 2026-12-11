import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { LearnView } from "@/components/training/learn-view";
import { listCategoryNames, memberModules } from "@/lib/learn/store";
import { myWork } from "@/lib/scenarios/assignments";
import { requireMembership } from "@/lib/tenant/guards";
import { canBuildTraining, isStaffRole } from "@/lib/types";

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
  const { agency, membership, user } = await requireMembership(slug);
  const staff = isStaffRole(membership.role);
  const [{ modules, completed, started }, categories, work] = await Promise.all([
    memberModules(agency.id, user.id),
    listCategoryNames(agency.id),
    // Trainees practice here too: scenarios open to all, as often as they like.
    staff ? null : myWork(agency.id, user.id),
  ]);
  return <LearnView slug={slug} staff={staff} builds={canBuildTraining(agency, membership.role)} modules={modules} completed={completed} started={started} categories={categories} practice={work?.practice ?? []} />;
}
