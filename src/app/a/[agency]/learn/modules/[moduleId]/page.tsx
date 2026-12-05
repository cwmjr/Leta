import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CheckCircle2Icon, CircleDotIcon, CircleIcon, LockIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { ProgressBar } from "@/components/lesson/progress-bar";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { estimateMinutes } from "@/lib/learn/blocks";
import { lessonObjectives, memberModules, versionBlocks } from "@/lib/learn/store";
import { requireMembership } from "@/lib/tenant/guards";
import { canBuildTraining, isStaffRole } from "@/lib/types";

export const metadata: Metadata = { title: "Module" };

type Props = PageProps<"/a/[agency]/learn/modules/[moduleId]">;

export default function ModulePage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, moduleId } = await params;
  const { agency, membership, user } = await requireMembership(slug);
  const staff = isStaffRole(membership.role);
  const builds = canBuildTraining(agency, membership.role);
  const { modules, completed, started } = await memberModules(agency.id, user.id);
  const entry = modules.find((m) => m.module.id === moduleId);
  if (!entry) notFound();
  const { module, lessons, waitingFor } = entry;
  const [objectives, blocks] = await Promise.all([
    lessonObjectives(agency.id, lessons.map((l) => l.id)),
    versionBlocks(agency.id, lessons.flatMap((l) => l.current_version_id ?? [])),
  ]);
  const locked = !staff && waitingFor.length > 0;
  const next = lessons.find((l) => !completed.has(l.id));

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/a/${slug}/learn`} className="text-muted-foreground hover:underline">
          ← Learn
        </Link>
      </p>
      <PageHeader
        title={module.title}
        description={module.description}
        actions={
          <>
            {builds && (
              <Link href={`/a/${slug}/studio/modules/${module.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                Edit in the studio
              </Link>
            )}
            {!locked && next && (
              <Link href={`/a/${slug}/learn/lessons/${next.id}`} className={buttonVariants({})}>
                {entry.completed > 0 || started.has(next.id) ? "Continue" : "Start"}
              </Link>
            )}
          </>
        }
      />
      <div className="max-w-3xl space-y-6">
        {waitingFor.length > 0 && (
          <div className="flex items-start gap-3 rounded-xl border bg-muted/40 p-4 text-sm">
            <LockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <p>
              {staff ? "Trainees finish " : "To open this module, finish "}
              {waitingFor.map((m, i) => (
                <span key={m.id}>
                  {i > 0 && " and "}
                  <Link href={`/a/${slug}/learn/modules/${m.id}`} className="font-medium underline">
                    {m.title}
                  </Link>
                </span>
              ))}
              {staff ? " before this one." : "."}
            </p>
          </div>
        )}
        <div className="space-y-1.5">
          <p className="text-sm text-muted-foreground">
            {entry.completed} of {lessons.length} lesson{lessons.length === 1 ? "" : "s"} finished
          </p>
          <ProgressBar value={entry.completed} max={lessons.length} label="Lessons finished" />
        </div>
        <ol className="divide-y rounded-xl border">
          {lessons.map((lesson, i) => {
            const done = completed.has(lesson.id);
            const Icon = done ? CheckCircle2Icon : started.has(lesson.id) ? CircleDotIcon : CircleIcon;
            const status = done ? "Finished" : started.has(lesson.id) ? "Started" : "Not started";
            const minutes = estimateMinutes(blocks.get(lesson.current_version_id ?? "") ?? []);
            const teaches = objectives.get(lesson.id) ?? [];
            return (
              <li key={lesson.id} className="flex items-start gap-3 px-4 py-3">
                <Icon className={`mt-0.5 size-4 shrink-0 ${done ? "text-emerald-600" : "text-muted-foreground"}`} aria-label={status} />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-medium">
                    {locked ? (
                      <>
                        {i + 1}. {lesson.title}
                      </>
                    ) : (
                      <Link href={`/a/${slug}/learn/lessons/${lesson.id}`} className="hover:underline">
                        {i + 1}. {lesson.title}
                      </Link>
                    )}
                  </p>
                  {lesson.summary && <p className="text-sm text-muted-foreground">{lesson.summary}</p>}
                  {teaches.length > 0 && <p className="text-xs text-muted-foreground">Objectives: {teaches.map((o) => o.code || o.title).join(", ")}</p>}
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">{minutes} min</span>
              </li>
            );
          })}
        </ol>
      </div>
    </>
  );
}
