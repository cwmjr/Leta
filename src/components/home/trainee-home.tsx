import Link from "next/link";
import { CheckCircle2Icon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Meters, Panel, Stats, tests } from "@/components/insights/figures";
import { PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { SKILL_LABELS, SKILLS, lessonsToReview, percentText } from "@/lib/insights/mastery";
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
  const total = learn.modules.reduce((n, m) => n + m.lessons.length, 0);
  const done = learn.modules.reduce((n, m) => n + m.completed, 0);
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
              You&apos;re up to date.{practice.length > 0 && " You can still practice under Test."}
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
              And {steps.length - MAX_STEPS} more under <Link href={`${base}/test`} className="underline">Test</Link>.
            </p>
          )}
        </section>
        <Stats
          className="sm:grid-cols-3 lg:grid-cols-3"
          items={[
            { label: "Lessons finished", value: total ? `${done} of ${total}` : "–", href: `${base}/learn`, note: total ? undefined : "None published yet" },
            { label: "Average on tests", value: report.average === null ? "–" : percentText(report.average), href: `${base}/test`, note: report.tests ? tests(report.tests) : "No results yet" },
            { label: "Waiting for a reviewer", value: String(waiting), note: waiting ? "You'll get your results once they've decided" : undefined },
          ]}
        />
        <div className="grid items-start gap-6 lg:grid-cols-2">
          {report.tests > 0 && (
            <Panel id="skills" title="How you're doing" note="Your share of the points on tests you have results for.">
              <Meters items={SKILLS.flatMap((id) => report.skills.filter((s) => s.id === id)).map((s) => ({ id: s.id, label: SKILL_LABELS[s.id], percent: s.percent, note: tests(s.tests) }))} empty="Nothing has been scored yet." />
            </Panel>
          )}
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
