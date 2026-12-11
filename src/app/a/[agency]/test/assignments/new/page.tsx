import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { PRESETS } from "@/lib/scenarios/rules";
import { requireMembership } from "@/lib/tenant/guards";
import { saveAssignment, type AssignmentInput } from "../../actions";
import { AssignmentForm } from "../../assignment-form";
import { assignmentOptions } from "../../assignment-options";

export const metadata: Metadata = { title: "New Assignment" };

const BLANK: AssignmentInput = {
  title: "",
  instructions: "",
  ...PRESETS[0].rules,
  lessons_first: false,
  opens_at: null,
  due_at: null,
  courseIds: [],
  moduleIds: [],
  lessonIds: [],
  scenarioIds: [],
  categoryIds: [],
  traineeIds: [],
};

type Props = PageProps<"/a/[agency]/test/assignments/new">;

export default function NewAssignmentPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

async function Content({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ agency: slug }, query] = await Promise.all([params, searchParams]);
  const ctx = await requireMembership(slug, ["admin", "fto"]);
  const options = await assignmentOptions(ctx);
  // Opened from a scenario, a course, a module or a trainee: start with it chosen, if it can be assigned.
  const scenario = options.categories.flatMap((c) => c.scenarios).find((s) => s.id === one(query.scenario));
  const course = options.courses.find((c) => c.id === one(query.course));
  const learnModule = options.modules.find((m) => m.id === one(query.module));
  const trainee = options.trainees.find((t) => t.id === one(query.trainee));
  const initial: AssignmentInput = {
    ...BLANK,
    // A topic's lessons with its test (from Build) is named after the topic, and the lessons come first.
    title: (learnModule && scenario ? learnModule.title : undefined) ?? scenario?.title ?? course?.title ?? learnModule?.title ?? "",
    courseIds: course ? [course.id] : [],
    scenarioIds: scenario ? [scenario.id] : [],
    moduleIds: learnModule ? [learnModule.id] : [],
    traineeIds: trainee ? [trainee.id] : [],
    ...(learnModule && scenario && { lessons_first: true }),
  };
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/a/${slug}/test`} className="text-muted-foreground hover:underline">
          ← All assignments
        </Link>
      </p>
      <PageHeader
        title={trainee ? `New Assignment for ${trainee.name}` : "New Assignment"}
        description={ctx.membership.role === "fto" ? "You can assign work to the trainees paired with you." : undefined}
      />
      <AssignmentForm initial={initial} options={options} save={saveAssignment.bind(null, slug, null)} isNew />
    </>
  );
}
