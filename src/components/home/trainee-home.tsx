import Link from "next/link";
import { CheckCircle2Icon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Panel } from "@/components/insights/figures";
import { PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { lessonsToReview } from "@/lib/insights/mastery";
import { nextSteps } from "@/lib/insights/next-steps";
import { getTrainingReport, lessonsAskedFor, listObjectives, listTeaching } from "@/lib/insights/store";
import { memberModules } from "@/lib/learn/store";
import { myWork } from "@/lib/scenarios/assignments";
import type { AgencyContext } from "@/lib/tenant/guards";
import { nowIso } from "@/lib/time";

const MAX_STEPS = 6;

/** What a trainee should do next, how far they are, and how they're doing. */
export async function TraineeHome({ ctx: { agency, user }, greeting }: { ctx: AgencyContext; greeting: string }) {
  const base = `/a/${agency.slug}`;
  const [{ assigned, practice }, learn, report, asked, teaching, objectives] = await Promise.all([myWork(agency.id, user.id), memberModules(agency.id, user.id), getTrainingReport(agency.id, { userId: user.id }), lessonsAskedFor(agency.id, user.id), listTeaching(agency.id), listObjectives(agency.id)]);
  const steps = nextSteps(assigned, learn.modules, learn.completed, Date.parse(nowIso()));
  const waiting = assigned.flatMap((a) => a.scenarios.flatMap((s) => s.attempts)).filter((a) => a.status === "submitted" && a.results === "after_review" && !a.released_at).length;
  const back = lessonsToReview(asked, report.each[0], teaching, objectives);
  return (
    <>
      <PageHeader title={greeting} description={agency.name} />
      <div className="space-y-6">
        <section aria-labelledby="next-title" className="space-y-3">
          <h2 id="next-title" className="text-lg font-semibold">
            What to do next
          </h2>
          {steps.length === 0 ? (
            <p className="flex items-center gap-2 rounded-xl border p-4 text-sm">
              <CheckCircle2Icon className="size-4 text-emerald-600" aria-hidden />
              You&apos;re up to date.
              {practice.length > 0 && <Link href={`${base}/test?view=practice`} className="underline underline-offset-4">Browse practice</Link>}
            </p>
          ) : (
            <ul className="divide-y rounded-xl border">
              {steps.slice(0, MAX_STEPS).map((s, i) => (
                <li key={s.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <div className="min-w-48 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {s.title}
                      {s.late && <Badge variant="destructive">{s.at ? "Overdue" : "Out of time"}</Badge>}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {s.note}
                      {s.at && (
                        <>
                          {s.late ? " · was due " : " · due "}
                          <LocalDate value={s.at} time />
                        </>
                      )}
                    </p>
                  </div>
                  <Link href={`${base}${s.path}`} className={buttonVariants({ size: "sm", variant: i === 0 ? "default" : "outline" })}>
                    {s.action}
                    <span className="sr-only">: {s.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {steps.length > MAX_STEPS && (
            <p className="text-sm text-muted-foreground">
              And {steps.length - MAX_STEPS} more under <Link href={`${base}/test`} className="underline">My Training</Link>.
            </p>
          )}
        </section>
        {waiting > 0 && (
          <Link href={`${base}/test?view=history`} className="inline-block text-sm underline underline-offset-4">
            {waiting} {waiting === 1 ? "submission" : "submissions"} awaiting review
          </Link>
        )}
        <div className="max-w-2xl">
          {back.length > 0 && (
            <Panel id="lessons" title="Lessons to go back to" note="From your reviewers, and for what went least well.">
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
          )}
        </div>
      </div>
    </>
  );
}
