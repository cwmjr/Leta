import Link from "next/link";
import { notFound } from "next/navigation";
import { SharedLesson } from "@/components/lesson/shared-lesson";
import { RequestDemoPanel } from "@/components/share/request-demo";
import { PageHeader } from "@/components/shell/empty-state";
import { citableSources, loadLessonLibrary } from "@/lib/learn/library";
import { getShared, sharingAgency } from "@/lib/share/content";
import { createAdminClient } from "@/lib/supabase/admin";
import { submitShared, trackShared } from "./actions";

/** One shared lesson, on its own or as part of a shared module. */
export async function SharedLessonPage({ token, lessonId }: { token: string; lessonId?: string }) {
  const shared = await getShared(token, lessonId);
  const lesson = shared?.lesson;
  if (!shared || !lesson) notFound();
  const agency = await sharingAgency(token);
  const db = createAdminClient();
  const [library, sources] = await Promise.all([loadLessonLibrary(agency.id, lesson.blocks, db), citableSources(agency.id, lesson.sources, db)]);
  const at = shared.lessons.findIndex((l) => l.id === lesson.id);
  const following = shared.lessons[at + 1];
  const home = `/share/${token}`;

  return (
    <>
      {shared.module && (
        <p className="mb-2 text-sm">
          <Link href={home} className="text-muted-foreground hover:underline">
            ← {shared.module.title}
          </Link>
        </p>
      )}
      <PageHeader title={lesson.title} description={lesson.summary} />
      {lesson.objectives.length > 0 && (
        <details className="mb-8 rounded-lg border px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">What You&apos;ll Learn</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
            {lesson.objectives.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </details>
      )}
      <SharedLesson
        key={lesson.version_id}
        linkKey={token.slice(0, 12)}
        lessonId={lesson.id}
        blocks={lesson.blocks}
        library={library}
        sources={sources}
        submit={submitShared.bind(null, token, lesson.id)}
        track={trackShared.bind(null, token, lesson.id)}
        next={following ? { href: `${home}/${following.id}`, label: `Next: ${following.title}` } : shared.module ? { href: home, label: "Back to the module" } : undefined}
      />
      <RequestDemoPanel />
    </>
  );
}
