import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LibraryBigIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { courseLessons } from "@/lib/learn/courses";
import { listCourseItems, listCourses, listLessons, listModules } from "@/lib/learn/store";
import type { Course } from "@/lib/learn/types";
import { requirePublisher } from "@/lib/tenant/guards";
import { createCourse } from "./actions";
import { NewCourseDialog } from "./course-forms";

export const metadata: Metadata = { title: "Courses" };

export default function CoursesPage({ params }: PageProps<"/a/[agency]/studio/courses">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

async function Content({ params }: Pick<PageProps<"/a/[agency]/studio/courses">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requirePublisher(slug);
  const [courses, items, modules, lessons] = await Promise.all([listCourses(agency.id), listCourseItems(agency.id), listModules(agency.id), listLessons(agency.id)]);
  // What trainees get: published modules' published lessons.
  const open = modules.filter((m) => m.status === "published").map((module) => ({ module, lessons: lessons.filter((l) => l.module_id === module.id && l.current_version_id && !l.archived_at) }));
  const rows = courses.map((course) => {
    const own = items.filter((i) => i.course_id === course.id);
    return {
      course,
      modules: own.filter((i) => i.module_id).length,
      lessons: own.filter((i) => i.lesson_id).length,
      live: courseLessons(course.id, items, open).length,
    };
  });
  const active = rows.filter((r) => !r.course.archived_at);
  const archived = rows.filter((r) => r.course.archived_at);

  return (
    <>
      <PageHeader
        title="Courses"
        description="Bundle modules and lessons under one name, like Intro to Report Writing, and assign them in one go."
        actions={<NewCourseDialog create={createCourse.bind(null, slug)} />}
      />
      <div className="space-y-8">
        {active.length === 0 ? (
          <EmptyState icon={LibraryBigIcon} title="No Courses Yet">
            Create a course, add the modules and lessons it covers, then assign it to trainees.
          </EmptyState>
        ) : (
          <CourseList slug={slug} rows={active} />
        )}
        {archived.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-medium">Archived ({archived.length})</summary>
            <div className="mt-3">
              <CourseList slug={slug} rows={archived} />
            </div>
          </details>
        )}
      </div>
    </>
  );
}

function CourseList({ slug, rows }: { slug: string; rows: { course: Course; modules: number; lessons: number; live: number }[] }) {
  return (
    <ul className="divide-y rounded-xl border">
      {rows.map(({ course, modules, lessons, live }) => (
        <li key={course.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
          <div className="min-w-48 flex-1">
            <Link href={`/a/${slug}/studio/courses/${course.id}`} className="font-medium hover:underline">
              {course.title}
            </Link>
            <p className="text-xs text-muted-foreground">
              {modules + lessons === 0
                ? "Empty"
                : [modules > 0 && plural(modules, "module"), lessons > 0 && plural(lessons, "lesson")].filter(Boolean).join(" and ") + ` · ${live === 0 ? "nothing published yet" : `${plural(live, "lesson")} for trainees`}`}
            </p>
          </div>
          {live > 0 && !course.archived_at && (
            <Link href={`/a/${slug}/test/assignments/new?course=${course.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Assign
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}
