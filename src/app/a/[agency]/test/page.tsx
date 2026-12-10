import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CheckCircle2Icon, CircleIcon, ClipboardCheckIcon, PlusIcon } from "lucide-react";
import { Meters, Panel, Stats, tests } from "@/components/insights/figures";
import { TrainingNav } from "@/components/lesson/training-nav";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { ScrollToHash } from "@/components/shell/scroll-to-hash";
import { byCategory, listCategoryNames } from "@/lib/learn/store";
import { percentText, SKILLS, SKILL_LABELS } from "@/lib/insights/mastery";
import { getTrainingReport } from "@/lib/insights/store";
import { myWork, type AssignedLesson, type AssignedScenario, type AssignedWork } from "@/lib/scenarios/assignments";
import { lessonPath, looseLessons } from "@/lib/scenarios/lesson-order";
import { describeRules, summarizeRules } from "@/lib/scenarios/rules";
import { listAssignmentItems, listAssignments, listRecipients, listSubmissions } from "@/lib/scenarios/store";
import { DIFFICULTY_LABELS, type Assignment } from "@/lib/scenarios/types";
import { requireMembership, type AgencyContext } from "@/lib/tenant/guards";
import { hasPassed } from "@/lib/time";
import { isStaffRole } from "@/lib/types";
import { startWork } from "./actions";
import { StartButton } from "./start-button";

export async function generateMetadata({ params }: PageProps<"/a/[agency]/test">): Promise<Metadata> {
  const { membership } = await requireMembership((await params).agency);
  return { title: isStaffRole(membership.role) ? "Assignments" : "My Training" };
}

export default function TestPage({ params, searchParams }: PageProps<"/a/[agency]/test">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: PageProps<"/a/[agency]/test">) {
  const { agency: slug } = await params;
  const ctx = await requireMembership(slug);
  if (isStaffRole(ctx.membership.role)) return <Manage ctx={ctx} />;
  const { view } = await searchParams;
  return <MyWork ctx={ctx} view={view === "practice" || view === "history" ? view : "todo"} />;
}

// ---------------------------------------------------------------------------------------------
// Trainees
// ---------------------------------------------------------------------------------------------
function ScenarioLine({ slug, item, assignment, blocked }: { slug: string; item: AssignedScenario; assignment: Assignment | null; blocked: string | null }) {
  const { scenario, attempts } = item;
  const open = attempts.find((a) => a.status === "in_progress");
  const done = attempts.filter((a) => a.status === "submitted");
  const latest = done[0];
  const available = scenario.current_version_id !== null && !scenario.archived_at;
  const more = available && !blocked && (assignment?.max_attempts == null || attempts.length < assignment.max_attempts);
  const shown = latest && (latest.results === "immediate" || latest.released_at);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-48 flex-1">
        <p className="font-medium">{scenario.title}</p>
        <p className="text-xs text-muted-foreground">
          {DIFFICULTY_LABELS[scenario.difficulty]}
          {latest && (
            <>
              {" · "}
              <Link href={`/a/${slug}/test/work/${latest.id}`} className="underline">
                {shown ? "View feedback" : "Awaiting review"}
              </Link>
              {latest.late && " · late"}
            </>
          )}
          {open?.returned_at && <span className="font-medium text-foreground"> · Your reviewer sent it back for changes</span>}
        </p>
      </div>
      {open ? (
        <Link href={`/a/${slug}/test/work/${open.id}`} className={buttonVariants({ size: "sm" })}>
          {open.returned_at ? "Review requested changes" : hasPassed(open.deadline_at) ? "Submit saved work" : "Continue"}
        </Link>
      ) : more ? (
        <StartButton title={scenario.title} rules={assignment ? describeRules(assignment) : []} timed={assignment?.time_limit_minutes != null} again={done.length > 0} start={startWork.bind(null, slug, scenario.id, assignment?.id ?? null)} />
      ) : (
        blocked && !latest && <span className="text-sm text-muted-foreground">{blocked}</span>
      )}
    </li>
  );
}

function LessonLines({ slug, lessons, assignmentId }: { slug: string; lessons: AssignedLesson[]; assignmentId: string }) {
  return (
    <ul className="divide-y">
      {lessons.map((l) => (
        <li key={l.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
          {l.done ? <CheckCircle2Icon className="size-4 shrink-0 text-emerald-600" aria-label="Finished" /> : <CircleIcon className="size-4 shrink-0 text-muted-foreground" aria-label="Not finished" />}
          <Link href={`/a/${slug}${lessonPath(l.id, assignmentId)}`} className="hover:underline">
            {l.title}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function assignmentDone({ lessons, scenarios }: AssignedWork) {
  return lessons.every((lesson) => lesson.done) && scenarios.every(({ attempts }) => (
    attempts.some((attempt) => attempt.status === "submitted") && !attempts.some((attempt) => attempt.status === "in_progress")
  ));
}

function AssignmentCard({ slug, work }: { slug: string; work: AssignedWork }) {
  const { assignment: a, lessons, courses, scenarios } = work;
  const left = lessons.filter((l) => !l.done).length;
  // Lessons that came on their own or with a module; a course's lessons show under the course.
  const loose = looseLessons(work);
  const early = a.opens_at !== null && !hasPassed(a.opens_at);
  const finished = assignmentDone(work);
  const awaitingReview = finished && scenarios.some((s) => s.attempts[0]?.results === "after_review" && !s.attempts[0]?.released_at);
  const overdue = !finished && hasPassed(a.due_at);
  const blocked = early ? "Not open yet" : a.lessons_first && left > 0 ? "Opens when the lessons are finished" : null;
  return (
    <section id={`a-${a.id}`} aria-labelledby={`title-${a.id}`} tabIndex={-1} className="scroll-mt-24 rounded-xl border bg-card">
      <div className="space-y-1 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={`title-${a.id}`} className="flex-1 text-lg font-semibold">
            {a.title}
          </h2>
          {finished && <Badge variant="secondary">{awaitingReview ? "Awaiting review" : "Done"}</Badge>}
          {overdue && <Badge variant="destructive">Overdue</Badge>}
        </div>
        <p className="text-sm text-muted-foreground">
          {early && a.opens_at && (
            <>
              Opens <LocalDate value={a.opens_at} time />
              {" · "}
            </>
          )}
          {a.due_at ? (
            <>
              Due <LocalDate value={a.due_at} time />
            </>
          ) : (
            "No due date"
          )}
          {scenarios.length > 0 && ` · ${summarizeRules(a)}`}
        </p>
        {a.instructions && <p className="pt-1 text-sm whitespace-pre-line">{a.instructions}</p>}
      </div>
      {courses.map((c) => (
        <section key={c.id} aria-label={c.title} className="border-t">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 pt-3 pb-1">
            {/* An assignment is often named after its course; then the name isn't said twice. */}
            {c.title !== a.title && <h3 className="font-medium">{c.title}</h3>}
            <p className="text-xs text-muted-foreground tabular-nums">
              Course · {c.lessons.filter((l) => l.done).length} of {c.lessons.length} {c.lessons.length === 1 ? "lesson" : "lessons"} finished
            </p>
          </div>
          <LessonLines slug={slug} lessons={c.lessons} assignmentId={a.id} />
        </section>
      ))}
      {loose.length > 0 && (
        <div className="border-t">
          <LessonLines slug={slug} lessons={loose} assignmentId={a.id} />
        </div>
      )}
      {scenarios.length > 0 && (
        <ul className="divide-y border-t">
          {scenarios.map((s) => (
            <ScenarioLine key={s.scenario.id} slug={slug} item={s} assignment={a} blocked={blocked} />
          ))}
        </ul>
      )}
    </section>
  );
}

async function MyWork({ ctx: { agency, user }, view }: { ctx: AgencyContext; view: "todo" | "practice" | "history" }) {
  const [{ assigned, practice }, categories, report] = await Promise.all([
    myWork(agency.id, user.id),
    view === "practice" ? listCategoryNames(agency.id) : [],
    view === "history" ? getTrainingReport(agency.id, { userId: user.id }) : null,
  ]);
  const active = assigned.filter((work) => !assignmentDone(work));
  const complete = assigned.filter(assignmentDone);
  const history = view === "history" ? [...assigned.flatMap((item) => item.scenarios), ...practice]
    .flatMap(({ scenario, attempts }) => attempts.filter((attempt) => attempt.status === "submitted").map((attempt) => ({ title: scenario.title, attempt })))
    .sort((a, b) => (b.attempt.submitted_at ?? "").localeCompare(a.attempt.submitted_at ?? "")) : [];

  return (
    <>
      <PageHeader title="My Training" />
      <TrainingNav slug={agency.slug} current={view} />
      {/* Home links to one assignment here (#a-…); the cards only exist once this has streamed in. */}
      <ScrollToHash />
      <div className="max-w-4xl space-y-8">
        {view === "todo" && (active.length ? active.map((w) => <AssignmentCard key={w.assignment.id} slug={agency.slug} work={w} />) : (
          <EmptyState icon={ClipboardCheckIcon} title="No Assignments">
            Browse lessons or practice while you wait for new work.
          </EmptyState>
        ))}
        {view === "practice" && (practice.length > 0 ? (
          <section className="space-y-3" aria-labelledby="practice-title">
            <div className="space-y-1">
              <h2 id="practice-title" className="text-lg font-semibold">
                Practice
              </h2>
              <p className="text-sm text-muted-foreground">Open book, with no time limit. You get your results and AI feedback as soon as you hand in, and you can try again.</p>
            </div>
            {byCategory(practice, (p) => p.scenario.category_id, categories).map((g) => (
              <div key={g.id || "other"} className="space-y-1.5">
                <h3 className="text-sm font-medium text-muted-foreground">{g.name}</h3>
                <ul className="divide-y rounded-xl border">
                  {g.items.map((p) => (
                    <ScenarioLine key={p.scenario.id} slug={agency.slug} item={p} assignment={null} blocked={null} />
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ) : <EmptyState icon={ClipboardCheckIcon} title="No Practice Scenarios Yet" />)}
        {view === "history" && (
          <>
            {history.length > 0 && (
              <section className="space-y-3" aria-label="Submissions">
                <h2 className="text-lg font-semibold">Submissions</h2>
                <ul className="divide-y rounded-xl border">
                  {history.map(({ title, attempt }) => {
                    const visible = attempt.released_at || attempt.results === "immediate";
                    return (
                      <li key={attempt.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                        <div>
                          <p className="font-medium">{title}</p>
                          <p className="text-muted-foreground">{attempt.submitted_at && <LocalDate value={attempt.submitted_at} />}</p>
                        </div>
                        <Link href={`/a/${agency.slug}/test/work/${attempt.id}`} className="underline underline-offset-4">
                          {visible ? "View feedback" : "Awaiting review"}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            {complete.length > 0 && (
              <details>
                <summary className="cursor-pointer text-sm font-medium">Completed Assignments ({complete.length})</summary>
                <div className="mt-3 space-y-4">{complete.map((w) => <AssignmentCard key={w.assignment.id} slug={agency.slug} work={w} />)}</div>
              </details>
            )}
            {history.length === 0 && complete.length === 0 && <EmptyState icon={ClipboardCheckIcon} title="No History Yet" />}
            {report && report.tests > 0 && (
              <>
                <Stats items={[{ label: "Average on Tests", value: report.average === null ? "–" : percentText(report.average), note: tests(report.tests) }]} />
                <Panel id="skills" title="Results by Skill">
                  <Meters items={SKILLS.flatMap((id) => report.skills.filter((s) => s.id === id)).map((s) => ({ id: s.id, label: SKILL_LABELS[s.id], percent: s.percent, note: tests(s.tests) }))} empty="Nothing has been scored yet." />
                </Panel>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------------------------
async function Manage({ ctx: { agency, membership } }: { ctx: AgencyContext }) {
  const [assignments, items, recipients, submissions] = await Promise.all([listAssignments(agency.id, { archived: true }), listAssignmentItems(agency.id), listRecipients(agency.id), listSubmissions(agency.id)]);
  const line = (a: Assignment) => {
    const scenarios = items.filter((i) => i.assignment_id === a.id && i.scenario_id).map((i) => i.scenario_id!);
    const people = recipients.get(a.id) ?? [];
    const handedIn = new Set(submissions.filter((s) => s.assignment_id === a.id && s.status === "submitted" && scenarios.includes(s.scenario_id) && people.includes(s.user_id)).map((s) => `${s.user_id}:${s.scenario_id}`)).size;
    const total = scenarios.length * people.length;
    return (
      <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
        <div className="min-w-48 flex-1">
          <Link href={`/a/${agency.slug}/test/assignments/${a.id}`} className="font-medium hover:underline">
            {a.title}
          </Link>
          <p className="text-xs text-muted-foreground">
            {people.length === 1 ? "1 trainee" : `${people.length} trainees`}
            {scenarios.length > 0 && ` · ${scenarios.length === 1 ? "1 scenario" : `${scenarios.length} scenarios`} · ${summarizeRules(a)}`}
          </p>
        </div>
        {total > 0 && (
          <p className="text-sm text-muted-foreground tabular-nums">
            {handedIn} of {total} handed in
          </p>
        )}
        <p className="w-40 text-right text-sm text-muted-foreground">
          {a.due_at ? (
            <>
              {hasPassed(a.due_at) ? "Was due" : "Due"} <LocalDate value={a.due_at} />
            </>
          ) : (
            "No due date"
          )}
        </p>
      </li>
    );
  };
  // FTOs see every assignment's name, but only their own trainees' work.
  const mine = assignments.filter((a) => membership.role === "admin" || recipients.has(a.id) || !a.archived_at);
  const active = mine.filter((a) => !a.archived_at);
  const archived = mine.filter((a) => a.archived_at);
  return (
    <>
      <PageHeader
        title="Assignments"
        description="Work you've assigned and how trainees are doing."
        actions={
          <Link href={`/a/${agency.slug}/test/assignments/new`} className={buttonVariants({ size: "sm" })}>
            <PlusIcon aria-hidden />
            New assignment
          </Link>
        }
      />
      <div className="space-y-8">
        {active.length === 0 ? (
          <EmptyState icon={ClipboardCheckIcon} title="Nothing Assigned Yet">
            Publish a scenario in the Studio, then assign it to your trainees.
          </EmptyState>
        ) : (
          <ul className="divide-y rounded-xl border">{active.map(line)}</ul>
        )}
        {archived.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-medium">Archived ({archived.length})</summary>
            <ul className="mt-3 divide-y rounded-xl border">{archived.map(line)}</ul>
          </details>
        )}
      </div>
    </>
  );
}
