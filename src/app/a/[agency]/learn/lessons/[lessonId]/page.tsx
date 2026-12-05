import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LockIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { LessonPlayer } from "@/components/lesson/lesson-player";
import { closedBook } from "@/components/scenario/closed-book";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { citableSources, loadLessonLibrary } from "@/lib/learn/library";
import { getVersion, lessonAttempts, lessonObjectives, listSources, memberModules } from "@/lib/learn/store";
import { requireMembership } from "@/lib/tenant/guards";
import { canBuildTraining, isStaffRole } from "@/lib/types";
import { finishLesson, submitBlock } from "../../actions";

export const metadata: Metadata = { title: "Lesson" };
// Feedback on writing waits for an AI answer.
export const maxDuration = 120;

type Props = PageProps<"/a/[agency]/learn/lessons/[lessonId]">;

export default function LessonPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, lessonId } = await params;
  const { agency, membership, user } = await requireMembership(slug);
  const closed = await closedBook(slug, agency.id, user.id, "library");
  if (closed) return closed;
  const staff = isStaffRole(membership.role);
  const builds = canBuildTraining(agency, membership.role);
  const { modules, completed } = await memberModules(agency.id, user.id);
  const entry = modules.find((m) => m.lessons.some((l) => l.id === lessonId));
  const lesson = entry?.lessons.find((l) => l.id === lessonId);
  if (!entry || !lesson?.current_version_id) notFound();
  const back = `/a/${slug}/learn/modules/${entry.module.id}`;

  if (!staff && entry.waitingFor.length) {
    return (
      <EmptyState icon={LockIcon} title="This lesson isn't open yet">
        Finish {entry.waitingFor.map((m) => m.title).join(" and ")} first.{" "}
        <Link href={back} className="underline">
          Go to the module
        </Link>
      </EmptyState>
    );
  }

  const version = await getVersion(agency.id, lesson.current_version_id);
  if (!version) notFound();
  const [library, sources, attempts, objectives] = await Promise.all([
    loadLessonLibrary(agency.id, version.blocks),
    listSources(agency.id, version.id).then((s) => citableSources(agency.id, s)),
    lessonAttempts(agency.id, user.id, lesson.id),
    lessonObjectives(agency.id, [lesson.id]),
  ]);
  const at = entry.lessons.indexOf(lesson);
  // The next lesson still to do, or back to the module once they all are.
  const next = [...entry.lessons.slice(at + 1), ...entry.lessons.slice(0, at)].find((l) => !completed.has(l.id));
  const teaches = objectives.get(lesson.id) ?? [];

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={back} className="text-muted-foreground hover:underline">
          ← {entry.module.title}
        </Link>
      </p>
      <PageHeader
        title={lesson.title}
        description={lesson.summary}
        actions={
          builds && (
            <Link href={`/a/${slug}/studio/lessons/${lesson.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Edit in the studio
            </Link>
          )
        }
      />
      {teaches.length > 0 && (
        <details className="mb-8 max-w-4xl rounded-lg border px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">What you&apos;ll learn</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
            {teaches.map((o) => (
              <li key={o.id}>{o.title}</li>
            ))}
          </ul>
        </details>
      )}
      <LessonPlayer
        // Start afresh when the lesson itself changes.
        key={version.id}
        slug={slug}
        blocks={version.blocks}
        library={library}
        sources={sources}
        attempts={attempts.latest}
        passed={[...attempts.passed]}
        completed={completed.has(lesson.id)}
        userId={user.id}
        submit={submitBlock.bind(null, slug, version.id)}
        complete={finishLesson.bind(null, slug, version.id)}
        next={next ? { href: `/a/${slug}/learn/lessons/${next.id}`, label: `Next: ${next.title}` } : { href: back, label: "Back to the module" }}
      />
    </>
  );
}
