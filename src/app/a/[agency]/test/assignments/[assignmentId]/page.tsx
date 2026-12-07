import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PencilIcon, UsersIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { lessonsIn } from "@/lib/scenarios/assignments";
import { summarizeRules } from "@/lib/scenarios/rules";
import { getAssignment, listAssignmentItems, listRecipients, listScenarios, listSubmissions, type SubmissionSummary } from "@/lib/scenarios/store";
import { listCourseItems, listCourses, listLessons, listModules } from "@/lib/learn/store";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { hasPassed } from "@/lib/time";
import { isStaffRole } from "@/lib/types";
import { collectWork, deleteAssignment, setAssignmentArchived } from "../../actions";

export const metadata: Metadata = { title: "Assignment" };
export const maxDuration = 120;

type Props = PageProps<"/a/[agency]/test/assignments/[assignmentId]">;

export default function AssignmentPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

/** Where a trainee is with one scenario: the latest try first, then links to the ones before it. */
function Attempts({ slug, attempts }: { slug: string; attempts: SubmissionSummary[] }) {
  const [latest, ...earlier] = attempts;
  if (!latest) return <span className="text-muted-foreground">Not started</span>;
  return (
    <div className="space-y-1">
      <Attempt slug={slug} latest={latest} numbered={earlier.length > 0} />
      {earlier
        .filter((e) => e.status === "submitted")
        .map((e) => (
          <p key={e.id} className="text-xs text-muted-foreground">
            <Link href={`/a/${slug}/review/${e.id}`} className="underline">
              Try {e.attempt_no}
              {e.grade?.percent != null && `: ${Math.round(e.grade.percent)}%`}
            </Link>
          </p>
        ))}
    </div>
  );
}

function Attempt({ slug, latest, numbered }: { slug: string; latest: SubmissionSummary; numbered: boolean }) {
  const tries = numbered ? ` (try ${latest.attempt_no})` : "";
  if (latest.status === "in_progress" && latest.returned_at) {
    return (
      <div className="space-y-0.5">
        <Link href={`/a/${slug}/review/${latest.id}`} className="font-medium underline">
          Sent back for changes{tries}
        </Link>
        <p className="text-xs text-muted-foreground">
          <LocalDate value={latest.returned_at} />
        </p>
      </div>
    );
  }
  if (latest.status === "in_progress") {
    return hasPassed(latest.deadline_at) ? (
      <div className="space-y-1">
        <p>Time ran out{tries}</p>
        <ConfirmActionButton label="Hand in what was saved" action={collectWork.bind(null, slug, latest.id)}>
          Hand in what was saved
        </ConfirmActionButton>
      </div>
    ) : (
      <span>Working on it{tries}</span>
    );
  }
  const { grade } = latest;
  return (
    <div className="space-y-0.5">
      <Link href={`/a/${slug}/review/${latest.id}`} className="font-medium underline">
        {grade?.percent != null ? `${Math.round(grade.percent)}%` : "Handed in"}
        {tries}
      </Link>
      <p className="text-xs text-muted-foreground">
        {[grade === null ? "not scored yet" : grade.waiting > 0 && `${grade.waiting} to score`, latest.late && "late", latest.handIns > 1 && "changed since the first time", latest.results === "after_review" && (latest.released_at ? "approved" : "to review")].filter(Boolean).join(" · ")}
      </p>
    </div>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, assignmentId } = await params;
  const { agency, membership, user } = await requireMembership(slug);
  // Trainees do their work from the list.
  if (!isStaffRole(membership.role)) redirect(`/a/${slug}/test`);
  const a = await getAssignment(agency.id, assignmentId);
  const supabase = await createClient();
  const [items, recipients, scenarios, submissions, modules, allLessons, courseList, courseItems] = await Promise.all([
    listAssignmentItems(agency.id, a.id),
    listRecipients(agency.id, a.id),
    listScenarios(agency.id),
    listSubmissions(agency.id, { assignmentId: a.id }),
    listModules(agency.id),
    listLessons(agency.id),
    listCourses(agency.id),
    listCourseItems(agency.id),
  ]);
  const ids = [...new Set([...(recipients.get(a.id) ?? []), ...submissions.map((s) => s.user_id)])];
  const published = modules.filter((m) => m.status === "published").map((module) => ({ module, lessons: allLessons.filter((l) => l.module_id === module.id && l.current_version_id && !l.archived_at) }));
  const lessons = lessonsIn(items, published, new Set(), { courses: courseList, items: courseItems });
  const courseNames = items.flatMap((i) => courseList.find((c) => c.id === i.course_id)?.title ?? []);
  const [{ data: people }, progress] = await Promise.all([
    ids.length ? supabase.from("profiles").select("id, full_name, email").in("id", ids) : { data: [] },
    ids.length && lessons.length
      ? fetchAll<{ user_id: string; lesson_id: string }>((from, to) => supabase.from("lesson_progress").select("user_id, lesson_id").eq("agency_id", agency.id).in("lesson_id", lessons.map((l) => l.id)).order("user_id").order("lesson_id").range(from, to))
      : [],
  ]);
  const names = new Map((people ?? []).map((p) => [p.id as string, (p.full_name || p.email) as string]));
  const rows = ids.map((id) => ({ id, name: names.get(id) ?? "Someone who has left" })).sort((x, y) => x.name.localeCompare(y.name));
  const columns = items.flatMap((i) => scenarios.find((s) => s.id === i.scenario_id) ?? []);
  const canManage = membership.role === "admin" || a.created_by === user.id;
  const currentRecipients = new Set(recipients.get(a.id) ?? []);
  const needsAttention = rows.flatMap((row) => {
    if (!currentRecipients.has(row.id)) return [];
    const attempts = submissions.filter((attempt) => attempt.user_id === row.id);
    const waiting = attempts.find((attempt) => attempt.status === "submitted" && attempt.results === "after_review" && !attempt.released_at);
    // As the trainee's own list counts it: a scenario taken away before they started it doesn't count.
    const unfinishedTest = columns.some((scenario) => {
      const tries = attempts.filter((attempt) => attempt.scenario_id === scenario.id);
      if (tries.length === 0) return !!scenario.current_version_id && !scenario.archived_at;
      return !tries.some((attempt) => attempt.status === "submitted") || tries.some((attempt) => attempt.status === "in_progress");
    });
    const unfinishedLesson = progress.filter((lesson) => lesson.user_id === row.id).length < lessons.length;
    const overdue = !a.archived_at && hasPassed(a.due_at) && (unfinishedLesson || unfinishedTest);
    return waiting || overdue ? [{ ...row, waiting, overdue }] : [];
  });

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/a/${slug}/test`} className="text-muted-foreground hover:underline">
          ← Assignments
        </Link>
      </p>
      <PageHeader
        title={a.title}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {a.archived_at && <Badge variant="outline">Archived</Badge>}
            {a.due_at ? (
              <span>
                Due <LocalDate value={a.due_at} time />
              </span>
            ) : (
              <span>No due date</span>
            )}
            {items.some((i) => i.scenario_id) && <span>· {summarizeRules(a)}</span>}
          </span>
        }
        actions={
          canManage && (
            <Link href={`/a/${slug}/test/assignments/${a.id}/edit`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              <PencilIcon aria-hidden />
              Change
            </Link>
          )
        }
      />
      <div className="space-y-8">
        {courseNames.length > 0 && <p className="text-sm">{courseNames.length === 1 ? "Course" : "Courses"}: {courseNames.join(", ")}</p>}
        {a.instructions && <p className="max-w-3xl text-sm whitespace-pre-line">{a.instructions}</p>}
        {needsAttention.length > 0 && (
          <section aria-labelledby="assignment-attention" className="space-y-3">
            <h2 id="assignment-attention" className="text-lg font-semibold">Needs Attention</h2>
            <ul className="divide-y rounded-xl border">
              {needsAttention.map(({ id, name, overdue, waiting }) => (
                <li key={id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <Link href={`/a/${slug}/trainees/${id}`} className="font-medium underline underline-offset-4">{name}</Link>
                  <div className="flex items-center gap-3">
                    {overdue && <Badge variant="destructive">Overdue</Badge>}
                    {waiting && <Link href={`/a/${slug}/review/${waiting.id}`} className="underline underline-offset-4">Review submission</Link>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        {rows.length === 0 ? (
          <EmptyState icon={UsersIcon} title="No Trainees Assigned">
            {membership.role === "fto" ? "You only see the trainees paired with you." : "Change the assignment to choose who it's for."}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Trainee</TableHead>
                  {lessons.length > 0 && <TableHead>Lessons</TableHead>}
                  {columns.map((s) => (
                    <TableHead key={s.id}>{s.title}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="align-top">
                      <Link href={`/a/${slug}/trainees/${r.id}`} className="font-medium hover:underline">
                        {r.name}
                      </Link>
                      {!recipients.get(a.id)?.includes(r.id) && <p className="text-xs text-muted-foreground">No longer assigned</p>}
                    </TableCell>
                    {lessons.length > 0 && (
                      <TableCell className="align-top tabular-nums">
                        {progress.filter((p) => p.user_id === r.id).length} of {lessons.length}
                      </TableCell>
                    )}
                    {columns.map((s) => (
                      <TableCell key={s.id} className="align-top">
                        <Attempts slug={slug} attempts={submissions.filter((x) => x.user_id === r.id && x.scenario_id === s.id)} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {canManage && (
          <section className="flex flex-wrap gap-2 border-t pt-6" aria-label="Archive or delete">
            {a.archived_at ? (
              <ConfirmActionButton label="Restore" action={setAssignmentArchived.bind(null, slug, a.id, false)}>
                Restore
              </ConfirmActionButton>
            ) : (
              <ConfirmActionButton label="Archive" action={setAssignmentArchived.bind(null, slug, a.id, true)} confirm="Archive Assignment? Trainees won't see it, and no one can start it. Their work is kept.">
                Archive
              </ConfirmActionButton>
            )}
            <ConfirmActionButton label="Delete" variant="ghost" action={deleteAssignment.bind(null, slug, a.id)} confirm="Delete Assignment? This can't be undone.">
              Delete
            </ConfirmActionButton>
          </section>
        )}
      </div>
    </>
  );
}
