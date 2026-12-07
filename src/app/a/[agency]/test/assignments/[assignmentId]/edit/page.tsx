import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { getAssignment, listAssignmentItems, listRecipients } from "@/lib/scenarios/store";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { saveAssignment } from "../../../actions";
import { AssignmentForm } from "../../../assignment-form";
import { assignmentOptions } from "../../../assignment-options";

export const metadata: Metadata = { title: "Edit Assignment" };

type Props = PageProps<"/a/[agency]/test/assignments/[assignmentId]/edit">;

export default function EditAssignmentPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, assignmentId } = await params;
  const ctx = await requireMembership(slug, ["admin", "fto"]);
  const { agency, membership, user } = ctx;
  const a = await getAssignment(agency.id, assignmentId);
  if (membership.role !== "admin" && a.created_by !== user.id) notFound();
  const supabase = await createClient();
  const [items, recipients, { data: categories }] = await Promise.all([
    listAssignmentItems(agency.id, a.id),
    listRecipients(agency.id, a.id),
    supabase.from("assignment_categories").select("category_id").eq("agency_id", agency.id).eq("assignment_id", a.id),
  ]);
  const ids = (key: "course_id" | "module_id" | "lesson_id" | "scenario_id") => items.flatMap((i) => i[key] ?? []);
  const scenarioIds = ids("scenario_id");
  const moduleIds = ids("module_id");
  const courseIds = ids("course_id");
  const options = await assignmentOptions(ctx, { scenarioIds, moduleIds, courseIds });
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/a/${slug}/test/assignments/${a.id}`} className="text-muted-foreground hover:underline">
          ← {a.title}
        </Link>
      </p>
      <PageHeader title="Edit Assignment" />
      <AssignmentForm
        initial={{
          title: a.title,
          instructions: a.instructions,
          forms_mode: a.forms_mode,
          library_open: a.library_open,
          tutor_allowed: a.tutor_allowed,
          time_limit_minutes: a.time_limit_minutes,
          max_attempts: a.max_attempts,
          results: a.results,
          lessons_first: a.lessons_first,
          opens_at: a.opens_at,
          due_at: a.due_at,
          courseIds,
          moduleIds,
          lessonIds: ids("lesson_id"),
          scenarioIds,
          categoryIds: (categories ?? []).map((c) => c.category_id as string),
          // Someone who's no longer a trainee here can't be kept on it.
          traineeIds: (recipients.get(a.id) ?? []).filter((r) => options.trainees.some((t) => t.id === r)),
        }}
        options={options}
        save={saveAssignment.bind(null, slug, a.id)}
        isNew={false}
      />
    </>
  );
}
