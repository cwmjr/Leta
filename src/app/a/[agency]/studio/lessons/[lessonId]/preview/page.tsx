import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LessonPlayer } from "@/components/lesson/lesson-player";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { citableSources, loadLessonLibrary } from "@/lib/learn/library";
import { getDraft, getLesson, getVersion, listSources } from "@/lib/learn/store";
import { requireMembership } from "@/lib/tenant/guards";
import { previewBlock } from "../../../actions";

export const metadata: Metadata = { title: "Try the lesson" };
export const maxDuration = 120;

type Props = PageProps<"/a/[agency]/studio/lessons/[lessonId]/preview">;

export default function LessonPreviewPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

/** The lesson exactly as trainees get it, from the draft if there is one. Nothing done here is recorded. */
async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, lessonId } = await params;
  const { agency } = await requireMembership(slug, ["admin", "fto"]);
  const lesson = await getLesson(agency.id, lessonId);
  const version = (await getDraft(agency.id, lesson.id)) ?? (lesson.current_version_id ? await getVersion(agency.id, lesson.current_version_id) : null);
  if (!version) notFound();
  const [library, sources] = await Promise.all([loadLessonLibrary(agency.id, version.blocks), listSources(agency.id, version.id).then((s) => citableSources(agency.id, s))]);
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/a/${slug}/studio/lessons/${lesson.id}`} className="text-muted-foreground hover:underline">
          ← Back to editing
        </Link>
      </p>
      <PageHeader title={lesson.title} description={lesson.summary} />
      <p className="mb-8 max-w-4xl rounded-lg bg-muted px-4 py-3 text-sm">This is how trainees will see it. You can do the exercises to try them; nothing is recorded.</p>
      <LessonPlayer
        // Saving a draft changes it, so start afresh with each version of it.
        key={`${version.id}-${version.updated_at}`}
        slug={slug}
        blocks={version.blocks}
        library={library}
        sources={sources}
        attempts={{}}
        passed={[]}
        completed={false}
        submit={previewBlock.bind(null, slug, version.id)}
      />
    </>
  );
}
