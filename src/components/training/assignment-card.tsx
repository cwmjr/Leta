import Link from "next/link";
import { CheckCircle2Icon, CircleIcon } from "lucide-react";
import { startWork } from "@/app/a/[agency]/test/actions";
import { StartButton } from "@/app/a/[agency]/test/start-button";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { LocalDate } from "@/components/shell/local-date";
import type { AssignedLesson, AssignedScenario, AssignedWork } from "@/lib/scenarios/assignments";
import { lessonPath, looseLessons } from "@/lib/scenarios/lesson-order";
import { describeRules, summarizeRules } from "@/lib/scenarios/rules";
import { DIFFICULTY_LABELS, type Assignment } from "@/lib/scenarios/types";
import { hasPassed } from "@/lib/time";

// A trainee's assignments, each a card with its lessons and scenarios, and the line for one scenario, which practice
// uses too. Their home page lists the cards.

export function ScenarioLine({ slug, item, assignment, blocked }: { slug: string; item: AssignedScenario; assignment: Assignment | null; blocked: string | null }) {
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

export function assignmentDone({ lessons, scenarios }: AssignedWork) {
  return lessons.every((lesson) => lesson.done) && scenarios.every(({ attempts }) => (
    attempts.some((attempt) => attempt.status === "submitted") && !attempts.some((attempt) => attempt.status === "in_progress")
  ));
}

export function AssignmentCard({ slug, work }: { slug: string; work: AssignedWork }) {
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
