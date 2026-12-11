import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BookOpenCheckIcon, CheckCircle2Icon, LockIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { ProgressBar } from "@/components/lesson/progress-bar";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { ScrollToHash } from "@/components/shell/scroll-to-hash";
import { ScenarioLine } from "@/components/training/assignment-card";
import { byCategory, listCategoryNames, memberModules, type ModuleOverview } from "@/lib/learn/store";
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

function ModuleCard({ slug, entry, locked }: { slug: string; entry: ModuleOverview; locked: boolean }) {
  const { module, lessons, completed, waitingFor } = entry;
  const finished = completed === lessons.length;
  return (
    <Link href={`/a/${slug}/learn/modules/${module.id}`} className="flex flex-col gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-primary/40">
      <div className="flex-1 space-y-1">
        <h3 className="flex items-start gap-2 font-medium">
          <span className="flex-1">{module.title}</span>
          {finished && <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Finished" />}
          {locked && <LockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Locked" />}
        </h3>
        {module.description && <p className="line-clamp-3 text-sm text-muted-foreground">{module.description}</p>}
      </div>
      {locked ? (
        <p className="text-xs text-muted-foreground">Finish {waitingFor.map((m) => m.title).join(" and ")} first.</p>
      ) : (
        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">
            {completed} of {lessons.length} lesson{lessons.length === 1 ? "" : "s"} finished
          </p>
          <ProgressBar value={completed} max={lessons.length} label={`Lessons finished in ${module.title}`} />
        </div>
      )}
    </Link>
  );
}

async function LearnPageContent({ params }: Pick<PageProps<"/a/[agency]/learn">, "params">) {
  const { agency: slug } = await params;
  const { agency, membership, user } = await requireMembership(slug);
  const staff = isStaffRole(membership.role);
  const builds = canBuildTraining(agency, membership.role);
  const [{ modules, completed, started }, categories, work] = await Promise.all([
    memberModules(agency.id, user.id),
    listCategoryNames(agency.id),
    // Trainees practice here too: scenarios open to all, as often as they like.
    staff ? null : myWork(agency.id, user.id),
  ]);
  const practice = work?.practice ?? [];

  const isLocked = (m: ModuleOverview) => !staff && m.waitingFor.length > 0;
  // Pick up the module that's under way, at its next lesson.
  const current = modules.find((m) => !isLocked(m) && m.completed < m.lessons.length && m.lessons.some((l) => completed.has(l.id) || started.has(l.id)));
  const next = current?.lessons.find((l) => !completed.has(l.id));

  return (
    <>
      {/* Practice is down this page: links to it (#practice) only find it once this has streamed in. */}
      <ScrollToHash />
      <PageHeader
        title={staff ? "Trainee View" : "Learn"}
        description={staff ? "The lessons as trainees see them." : "Lessons on report writing, forms, procedure, statutes and case law, and scenarios to practice on."}
        actions={
          builds && (
            <Link href={`/a/${slug}/build/training`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Make lessons and tests
            </Link>
          )
        }
      />
      {modules.length === 0 ? (
        <EmptyState icon={BookOpenCheckIcon} title="No Modules Published Yet">
          {builds ? (
            <>
              Build and publish modules in the{" "}
              <Link href={`/a/${slug}/studio`} className="underline">
                studio
              </Link>
              .
            </>
          ) : (
            <>When your agency publishes training modules, they&apos;ll appear here, grouped by category.</>
          )}
        </EmptyState>
      ) : (
        <div className="space-y-10">
          {current && next && (
            <section aria-label="Continue" className="flex flex-wrap items-center gap-4 rounded-xl border border-primary/30 bg-primary/5 p-4">
              <div className="min-w-60 flex-1">
                <p className="text-xs text-muted-foreground">{current.module.title}</p>
                <p className="font-medium">{next.title}</p>
              </div>
              <Link href={`/a/${slug}/learn/lessons/${next.id}`} className={buttonVariants({})}>
                Continue
              </Link>
            </section>
          )}
          {byCategory(modules, (m) => m.module.category_id, categories).map((group) => (
            <section key={group.id} aria-labelledby={`category-${group.id || "other"}`} className="space-y-3">
              <h2 id={`category-${group.id || "other"}`} className="text-lg font-semibold">
                {group.name}
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {group.items.map((m) => (
                  <ModuleCard key={m.module.id} slug={slug} entry={m} locked={isLocked(m)} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      {practice.length > 0 && (
        <section id="practice" aria-labelledby="practice-title" tabIndex={-1} className="mt-10 scroll-mt-24 space-y-3">
          <div className="space-y-1">
            <h2 id="practice-title" className="text-lg font-semibold">
              Practice Scenarios
            </h2>
            <p className="text-sm text-muted-foreground">Open book, with no time limit. You get your results and AI feedback as soon as you hand in, and you can try again.</p>
          </div>
          {byCategory(practice, (p) => p.scenario.category_id, categories).map((g) => (
            <div key={g.id || "other"} className="space-y-1.5">
              <h3 className="text-sm font-medium text-muted-foreground">{g.name}</h3>
              <ul className="divide-y rounded-xl border">
                {g.items.map((p) => (
                  <ScenarioLine key={p.scenario.id} slug={slug} item={p} assignment={null} blocked={null} />
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
