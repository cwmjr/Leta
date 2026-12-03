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

export const metadata: Metadata = { title: "New assignment" };

const BLANK: AssignmentInput = {
  title: "",
  instructions: "",
  ...PRESETS[0].rules,
  lessons_first: false,
  opens_at: null,
  due_at: null,
  moduleIds: [],
  lessonIds: [],
  scenarioIds: [],
  categoryIds: [],
  traineeIds: [],
};

export default function NewAssignmentPage({ params }: PageProps<"/a/[agency]/test/assignments/new">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<PageProps<"/a/[agency]/test/assignments/new">, "params">) {
  const { agency: slug } = await params;
  const ctx = await requireMembership(slug, ["admin", "fto"]);
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/a/${slug}/test`} className="text-muted-foreground hover:underline">
          ← Test
        </Link>
      </p>
      <PageHeader title="New assignment" description={ctx.membership.role === "fto" ? "You can assign work to the trainees paired with you." : undefined} />
      <AssignmentForm initial={BLANK} options={await assignmentOptions(ctx)} save={saveAssignment.bind(null, slug, null)} isNew />
    </>
  );
}
