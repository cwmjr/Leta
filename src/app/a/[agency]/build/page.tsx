import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PartyPopperIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { BuildStepList, LibrarySteps } from "@/components/build/steps";
import { AttentionList, loadAttention } from "@/components/home/attention";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { readyToAssign } from "@/lib/build/steps";
import { loadBuildSteps } from "@/lib/build/store";
import { requireMembership } from "@/lib/tenant/guards";
import { canBuildTraining } from "@/lib/types";
import { MakeLesson } from "./make-lesson";
import { TopicList } from "./topic-list";

export const metadata: Metadata = { title: "Build" };
// Lessons are made from this page: each part is written in a request of its own, and planning can take minutes.
export const maxDuration = 300;

/** How many of the newest lessons show here. The rest are a link away. */
const NEWEST = 5;

export default function BuildPage({ params }: PageProps<"/a/[agency]/build">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

/**
 * An admin's home. While the library is empty it's the steps to fill it. Once there's policy or law to teach from, it's
 * where lessons are made: what to teach, what's been made, and the library's steps smaller underneath.
 */
async function Content({ params }: Pick<PageProps<"/a/[agency]/build">, "params">) {
  const { agency: slug } = await params;
  const ctx = await requireMembership(slug, ["admin", "fto"]);
  const { agency, membership } = ctx;
  // FTOs who may build training only make lessons and tests; the library is an admin's.
  if (membership.role !== "admin") {
    if (canBuildTraining(agency, membership.role)) redirect(`/a/${slug}/build/training`);
    notFound();
  }
  const base = `/a/${slug}`;
  const [{ steps, counts }, notices] = await Promise.all([loadBuildSteps(agency.id), loadAttention(ctx)]);
  const canMake = counts.policyDocs + counts.reportManuals + counts.statutes + counts.cases > 0;
  const done = steps.filter((s) => s.state === "done").length;
  const firstName = ctx.user.fullName.split(" ")[0];

  return (
    <>
      <PageHeader
        title={firstName ? `Welcome, ${firstName}` : "Build Your Training"}
        description={`${agency.name} · ${done === 0 ? "Five steps take you from an empty library to training your trainees can do." : `${done} of ${steps.length} steps done.`}`}
      />
      <div className="space-y-8">
        {notices.length > 0 && (
          <section aria-labelledby="attention-title" className="space-y-3">
            <h2 id="attention-title" className="text-lg font-semibold">
              Needs Your Attention
            </h2>
            <AttentionList notices={notices} />
          </section>
        )}
        {canMake && <MakeLesson ctx={ctx} />}
        {canMake && <TopicList ctx={ctx} limit={NEWEST} />}
        {readyToAssign(steps) && (
          <section aria-labelledby="ready-title" className="flex flex-wrap items-center gap-4 rounded-xl border border-done/40 bg-done/10 p-5">
            <PartyPopperIcon className="size-6 text-done" aria-hidden />
            <div className="min-w-60 flex-1">
              <h2 id="ready-title" className="font-semibold">
                Your Training Is Ready
              </h2>
              <p className="text-sm text-muted-foreground">Invite your trainees and FTOs, then give out lessons and tests.</p>
            </div>
            <Link href={`${base}/admin/people`} className={buttonVariants({ variant: "outline" })}>
              Invite people
            </Link>
            <Link href={`${base}/test/assignments/new`} className={buttonVariants({})}>
              Assign training
            </Link>
          </section>
        )}
        <section aria-labelledby="steps-title" className="space-y-3">
          <h2 id="steps-title" className="text-lg font-semibold">
            {canMake ? "What Lessons Are Built From" : "Build Your Training"}
          </h2>
          {canMake ? <LibrarySteps base={base} steps={steps.filter((s) => s.key !== "training")} /> : <BuildStepList base={base} steps={steps} />}
        </section>
      </div>
    </>
  );
}
