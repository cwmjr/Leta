import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PartyPopperIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { BuildStepList } from "@/components/build/steps";
import { AttentionList, loadAttention } from "@/components/home/attention";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { readyToAssign } from "@/lib/build/steps";
import { loadBuildSteps } from "@/lib/build/store";
import { requireMembership } from "@/lib/tenant/guards";
import { canBuildTraining } from "@/lib/types";

export const metadata: Metadata = { title: "Build" };

export default function BuildPage({ params }: PageProps<"/a/[agency]/build">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

/** An admin's home: what needs them, then the five steps from an empty library to training trainees can do. */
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
  const [{ steps }, notices] = await Promise.all([loadBuildSteps(agency.id), loadAttention(ctx)]);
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
            Build Your Training
          </h2>
          <BuildStepList base={base} steps={steps} />
        </section>
      </div>
    </>
  );
}
