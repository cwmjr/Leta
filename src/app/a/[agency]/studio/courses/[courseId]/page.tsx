import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { courseLessons, type CoursePart } from "@/lib/learn/courses";
import { getCourse, listCourseItems, listLessons, listModules } from "@/lib/learn/store";
import { requirePublisher } from "@/lib/tenant/guards";
import { deleteCourse, saveCourse, setCourseArchived } from "../actions";
import { CourseEditor, type ModuleChoice } from "../course-forms";

export const metadata: Metadata = { title: "Course" };

type Props = PageProps<"/a/[agency]/studio/courses/[courseId]">;

export default function CoursePage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, courseId } = await params;
  const { agency } = await requirePublisher(slug);
  const course = await getCourse(agency.id, courseId);
  const [items, modules, lessons] = await Promise.all([listCourseItems(agency.id, course.id), listModules(agency.id), listLessons(agency.id)]);
  const parts = items.flatMap((i): CoursePart[] => (i.module_id ? [{ kind: "module", id: i.module_id }] : i.lesson_id ? [{ kind: "lesson", id: i.lesson_id }] : []));
  const inCourse = new Set(parts.map((p) => p.id));
  // Archived modules and lessons can't be added, but ones already in the course still show.
  const choices = modules
    .filter((m) => m.status !== "archived" || inCourse.has(m.id))
    .map((m): ModuleChoice => ({
      id: m.id,
      title: m.title,
      open: m.status === "published",
      archived: m.status === "archived",
      lessons: lessons.filter((l) => l.module_id === m.id && (!l.archived_at || inCourse.has(l.id))).map((l) => ({ id: l.id, title: l.title, open: l.current_version_id !== null && !l.archived_at })),
    }));
  const open = choices.filter((m) => m.open).map((m) => ({ module: { id: m.id }, lessons: m.lessons.filter((l) => l.open) }));
  const live = courseLessons(course.id, items, open).length;
  const archived = course.archived_at !== null;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/a/${slug}/studio/courses`} className="text-muted-foreground hover:underline">
          ← Courses
        </Link>
      </p>
      <PageHeader
        title={course.title}
        description={
          archived ? (
            <span className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">Archived</Badge>
              It can&apos;t be assigned. Assignments that have it keep it.
            </span>
          ) : live === 0 ? (
            "Trainees get it once something in it is published."
          ) : (
            `${live} ${live === 1 ? "lesson" : "lessons"} for trainees.`
          )
        }
        actions={
          !archived &&
          live > 0 && (
            <Link href={`/a/${slug}/test/assignments/new?course=${course.id}`} className={buttonVariants({ size: "sm" })}>
              Assign
            </Link>
          )
        }
      />
      <div className="space-y-8">
        <CourseEditor initial={{ title: course.title, description: course.description, parts }} modules={choices} save={saveCourse.bind(null, slug, course.id)} />
        <section className="flex flex-wrap gap-2 border-t pt-6" aria-label="Archive or delete">
          {archived ? (
            <ConfirmActionButton label="Restore course" action={setCourseArchived.bind(null, slug, course.id, false)}>
              Restore course
            </ConfirmActionButton>
          ) : (
            <ConfirmActionButton label="Archive course" action={setCourseArchived.bind(null, slug, course.id, true)} confirm="Archive Course? It can't be assigned any more. Assignments that already have it keep it.">
              Archive course
            </ConfirmActionButton>
          )}
          <ConfirmActionButton label="Delete course" variant="ghost" action={deleteCourse.bind(null, slug, course.id)} confirm="Delete Course? Its modules and lessons stay as they are. This can't be undone.">
            Delete course
          </ConfirmActionButton>
        </section>
      </div>
    </>
  );
}
