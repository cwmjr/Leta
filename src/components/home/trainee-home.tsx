import Link from "next/link";
import { CheckCircle2Icon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Panel } from "@/components/insights/figures";
import { PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { ScrollToHash } from "@/components/shell/scroll-to-hash";
import { AssignmentCard, assignmentDone } from "@/components/training/assignment-card";
import { lessonsToReview } from "@/lib/insights/mastery";
import { nextSteps, type NextStep } from "@/lib/insights/next-steps";
import { getTrainingReport, lessonsAskedFor, listObjectives, listTeaching } from "@/lib/insights/store";
import { memberModules } from "@/lib/learn/store";
import { myWork, type AssignedWork } from "@/lib/scenarios/assignments";
import type { AgencyContext } from "@/lib/tenant/guards";
import { nowIso } from "@/lib/time";

/**
 * A trainee's one place for what to do: the single next thing, then every assignment with its lessons and
 * scenarios, then lessons their reviewers and their weakest areas point them back to.
 */
export async function TraineeHome({ ctx: { agency, user }, greeting }: { ctx: AgencyContext; greeting: string }) {
  const [{ assigned, practice }, learn, report, asked, teaching, objectives] = await Promise.all([myWork(agency.id, user.id), memberModules(agency.id, user.id), getTrainingReport(agency.id, { userId: user.id }), lessonsAskedFor(agency.id, user.id), listTeaching(agency.id), listObjectives(agency.id)]);
  const [next] = nextSteps(assigned, learn.modules, learn.completed, Date.parse(nowIso()));
  const active = assigned.filter((work) => !assignmentDone(work));
  const waiting = assigned.flatMap((a) => a.scenarios.flatMap((s) => s.attempts)).filter((a) => a.status === "submitted" && a.results === "after_review" && !a.released_at).length;
  const back = lessonsToReview(asked, report.each[0], teaching, objectives);
  return <TraineeHomeView slug={agency.slug} agencyName={agency.name} greeting={greeting} next={next} active={active} hasPractice={practice.length > 0} back={back} waiting={waiting} />;
}

type ViewProps = {
  slug: string;
  agencyName: string;
  greeting: string;
  next: NextStep | undefined;
  /** Assignments not finished yet. */
  active: AssignedWork[];
  hasPractice: boolean;
  back: ReturnType<typeof lessonsToReview>;
  /** Scenarios handed in and waiting for a reviewer. */
  waiting: number;
};

/** What the trainee's home page shows, once it's loaded. */
export function TraineeHomeView({ slug, agencyName, greeting, next, active, hasPractice, back, waiting }: ViewProps) {
  const base = `/a/${slug}`;
  return (
    <>
      <PageHeader title={greeting} description={agencyName} />
      {/* Emails and the lesson pages link to one assignment here (#a-…); its card only exists once this has streamed in. */}
      <ScrollToHash />
      <div className="max-w-4xl space-y-8">
        {next ? (
          <section aria-labelledby="next-title" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-next-fill bg-card p-4 ring-2 ring-next-fill/30">
            <div className="min-w-60 flex-1 space-y-0.5">
              <h2 id="next-title" className="text-xs font-semibold tracking-wide text-next uppercase">
                Up Next
              </h2>
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {next.title}
                {next.late && <Badge variant="destructive">{next.at ? "Overdue" : "Out of time"}</Badge>}
              </p>
              <p className="text-sm text-muted-foreground">
                {next.note}
                {next.at && (
                  <>
                    {next.late ? " · was due " : " · due "}
                    <LocalDate value={next.at} time />
                  </>
                )}
              </p>
            </div>
            <Link href={`${base}${next.path}`} className={buttonVariants({})}>
              {next.action}
              <span className="sr-only">: {next.title}</span>
            </Link>
          </section>
        ) : (
          <p className="flex flex-wrap items-center gap-2 rounded-xl border p-4 text-sm">
            <CheckCircle2Icon className="size-4 text-emerald-600" aria-hidden />
            You&apos;re up to date.
            {hasPractice && (
              <Link href={`${base}/learn#practice`} className="underline underline-offset-4">
                Try a practice scenario
              </Link>
            )}
          </p>
        )}

        {active.length > 0 && (
          <section aria-labelledby="assignments-title" className="space-y-4">
            <h2 id="assignments-title" className="text-lg font-semibold">
              Your Assignments
            </h2>
            {active.map((w) => (
              <AssignmentCard key={w.assignment.id} slug={slug} work={w} />
            ))}
          </section>
        )}

        {back.length > 0 && (
          <div className="max-w-2xl">
            <Panel id="lessons" title="Lessons to Revisit" note="Suggested by your reviewers and your weakest areas.">
              <ul className="space-y-3 text-sm">
                {back.map((l) => (
                  <li key={l.id}>
                    <Link href={`${base}/learn/lessons/${l.id}`} className="font-medium hover:underline">
                      {l.title}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {l.module} · {l.reason}
                    </p>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        )}

        {waiting > 0 && (
          <p className="text-sm">
            <Link href={`${base}/results`} className="underline underline-offset-4">
              {waiting === 1 ? "1 scenario you handed in is" : `${waiting} scenarios you handed in are`} waiting for review
            </Link>
          </p>
        )}
      </div>
    </>
  );
}
