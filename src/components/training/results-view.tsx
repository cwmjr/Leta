import Link from "next/link";
import { ClipboardCheckIcon } from "lucide-react";
import { Meters, Panel, Stats, tests } from "@/components/insights/figures";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { percentText, SKILLS, SKILL_LABELS } from "@/lib/insights/mastery";
import type { getTrainingReport } from "@/lib/insights/store";
import type { AssignedScenario, AssignedWork } from "@/lib/scenarios/assignments";
import { AssignmentCard, assignmentDone } from "./assignment-card";

type Props = { slug: string; assigned: AssignedWork[]; practice: AssignedScenario[]; report: Awaited<ReturnType<typeof getTrainingReport>> };

/** A trainee's Results: how they're doing by skill, what they've handed in with the feedback on each, and finished assignments. */
export function ResultsView({ slug, assigned, practice, report }: Props) {
  const complete = assigned.filter(assignmentDone);
  const handedIn = [...assigned.flatMap((item) => item.scenarios), ...practice]
    .flatMap(({ scenario, attempts }) => attempts.filter((attempt) => attempt.status === "submitted").map((attempt) => ({ title: scenario.title, attempt })))
    .sort((a, b) => (b.attempt.submitted_at ?? "").localeCompare(a.attempt.submitted_at ?? ""));

  return (
    <>
      <PageHeader title="Results" description="Your feedback on each scenario you've handed in, and how you're doing." />
      <div className="max-w-4xl space-y-8">
        {report.tests > 0 && (
          <>
            <Stats items={[{ label: "Average on Tests", value: report.average === null ? "–" : percentText(report.average), note: tests(report.tests) }]} />
            <Panel id="skills" title="Results by Skill">
              <Meters items={SKILLS.flatMap((id) => report.skills.filter((s) => s.id === id)).map((s) => ({ id: s.id, label: SKILL_LABELS[s.id], percent: s.percent, note: tests(s.tests) }))} empty="Nothing has been scored yet." />
            </Panel>
          </>
        )}
        {handedIn.length > 0 && (
          <section className="space-y-3" aria-labelledby="handed-in-title">
            <h2 id="handed-in-title" className="text-lg font-semibold">
              Handed In
            </h2>
            <ul className="divide-y rounded-xl border">
              {handedIn.map(({ title, attempt }) => {
                const visible = attempt.released_at || attempt.results === "immediate";
                return (
                  <li key={attempt.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <div>
                      <p className="font-medium">{title}</p>
                      <p className="text-muted-foreground">{attempt.submitted_at && <LocalDate value={attempt.submitted_at} />}</p>
                    </div>
                    <Link href={`/a/${slug}/test/work/${attempt.id}`} className="underline underline-offset-4">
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
            <summary className="cursor-pointer text-sm font-medium">Finished Assignments ({complete.length})</summary>
            <div className="mt-3 space-y-4">
              {complete.map((w) => (
                <AssignmentCard key={w.assignment.id} slug={slug} work={w} />
              ))}
            </div>
          </details>
        )}
        {handedIn.length === 0 && complete.length === 0 && (
          <EmptyState icon={ClipboardCheckIcon} title="Nothing Handed In Yet">
            Your feedback appears here after you hand in a scenario.
          </EmptyState>
        )}
      </div>
    </>
  );
}
