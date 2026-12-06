import type { Metadata } from "next";
import { canBuildTraining } from "@/lib/types";
import Link from "next/link";
import { Suspense } from "react";
import { ChartNoAxesColumnIcon } from "lucide-react";
import { CohortFilter } from "@/components/insights/cohort-filter";
import { Meters, MonthColumns, Panel, Stats, tests } from "@/components/insights/figures";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { GOOD, MISSED_LABELS, SKILL_LABELS, SKILLS, WEAK, byMonth, count, missedByKind, percentText, strugglingWith, weakestFirst } from "@/lib/insights/mastery";
import { cohortScope } from "@/lib/insights/scope";
import { getTrainingReport, listObjectives } from "@/lib/insights/store";
import { listCategoryNames } from "@/lib/learn/store";
import { listScenarios } from "@/lib/scenarios/store";
import { requireMembership } from "@/lib/tenant/guards";
import { nowIso } from "@/lib/time";
import { titleCase } from "@/lib/title-case";

export const metadata: Metadata = { title: "Progress" };

type Props = PageProps<"/a/[agency]/trainees/results">;

export default function ResultsPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const MAX_OBJECTIVES = 12;

async function Content({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const { agency: slug } = await params;
  const { agency, membership } = await requireMembership(slug, ["admin", "fto"]);
  const builds = canBuildTraining(agency, membership.role);
  const { cohorts, cohort } = await cohortScope(agency.id, searchParams);
  const [report, objectives, categories, scenarios] = await Promise.all([getTrainingReport(agency.id, { cohortId: cohort?.id }), listObjectives(agency.id), listCategoryNames(agency.id), listScenarios(agency.id)]);

  const header = (
    <PageHeader title="Progress" description={membership.role === "fto" ? "How your trainees do on finished tests." : "How trainees do on finished tests."} actions={
      <>
        {report.tests > 0 && <Link href={`/a/${slug}/trainees/mastery${cohort ? `?cohort=${cohort.id}` : ""}`} className="text-sm underline underline-offset-4">Detailed mastery</Link>}
        <CohortFilter cohorts={cohorts} current={cohort?.id ?? null} />
      </>
    } />
  );
  if (report.tests === 0) {
    return (
      <>
        {header}
        <EmptyState icon={ChartNoAxesColumnIcon} title="No Finished Tests Yet">
          Results appear once trainees finish assigned tests. Practice doesn&apos;t count.
        </EmptyState>
      </>
    );
  }

  const categoryName = new Map(categories.map((c) => [c.id, c.name]));
  const scenarioTitle = new Map(scenarios.map((s) => [s.id, s.title]));
  const struggling = strugglingWith(report.each);
  const named = report.objectives.flatMap((f) => {
    const o = objectives.find((x) => x.id === f.id);
    return o ? [{ ...f, o }] : [];
  });
  const weakest = weakestFirst(named);

  return (
    <>
      {header}
      <div className="space-y-6">
        <Stats
          items={[
            { label: "Average Score", value: report.average === null ? "–" : percentText(report.average), note: tests(report.tests) },
            { label: "Trainees Tested", value: `${report.tested} of ${report.people}` },
            { label: "Required Forms Completed", value: report.formsNeeded ? percentText((report.formsDone / report.formsNeeded) * 100) : "–", note: report.formsNeeded ? `${report.formsDone} of ${report.formsNeeded}` : "No test needed a form" },
            { label: "Objectives Needing Work", value: String(named.filter((o) => o.percent < WEAK).length), note: `of ${named.length} tested` },
          ]}
        />
        <p className="text-xs text-muted-foreground">
          If someone did a scenario more than once, the last time counts. The line on each bar is at {GOOD}%. Below {WEAK}% is marked as needing work.
        </p>
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel id="skills" title="By Skill">
            <Meters items={SKILLS.flatMap((id) => report.skills.filter((s) => s.id === id)).map((s) => ({ id: s.id, label: SKILL_LABELS[s.id], percent: s.percent, note: tests(s.tests) }))} empty="Nothing has been scored yet." />
          </Panel>
          <Panel id="months" title="Average by Month" note="The past six months, by when the test was handed in.">
            <MonthColumns label="Average score by month" max={100} items={byMonth(report.months, nowIso()).map(({ month, entry }) => ({ month, value: entry?.percent ?? null, text: entry ? percentText(entry.percent) : "", note: entry ? tests(entry.tests) : undefined }))} />
          </Panel>
          <Panel id="objectives" title="Objectives, Weakest First" note={weakest.length > MAX_OBJECTIVES ? `The ${MAX_OBJECTIVES} weakest of ${weakest.length}. The Mastery page has them all.` : undefined}>
            <Meters
              items={weakest.slice(0, MAX_OBJECTIVES).map((f) => {
                const low = struggling.get(f.id) ?? 0;
                return { id: f.id, label: `${f.o.code} ${f.o.title}`, percent: f.percent, note: [tests(f.tests), low > 0 && `${count(low, "trainee")} below ${WEAK}%`].filter(Boolean).join(" · ") };
              })}
              empty="The tests so far aren't linked to objectives. Choose them in each scenario's details."
            />
          </Panel>
          <div className="space-y-6">
            <Panel id="categories" title="By Category">
              <Meters items={weakestFirst(report.categories).map((c) => ({ id: c.id ?? "", label: categoryName.get(c.id ?? "") ?? "Other", percent: c.percent, note: tests(c.tests) }))} empty="Nothing has been scored yet." />
            </Panel>
            <Panel id="criteria" title="What Reports Are Scored On" note="From every report type, weakest first.">
              <Meters items={weakestFirst(report.criteria).map((c) => ({ id: c.id, label: c.id, percent: c.percent, note: tests(c.tests) }))} empty="No report has been scored yet." />
            </Panel>
          </div>
        </div>
        <section aria-labelledby="missed-title" className="space-y-3">
          <div>
            <h2 id="missed-title" className="text-lg font-semibold">
              Most Common Mistakes
            </h2>
            <p className="text-sm text-muted-foreground">Out of everyone who did a test where it came up.</p>
          </div>
          {report.missed.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing has gone wrong yet.</p>
          ) : (
            <div className="grid items-start gap-6 lg:grid-cols-2">
              {missedByKind(report.missed).map((g) => (
                <div key={g.kind} className="rounded-xl border">
                  <h3 className="border-b px-4 py-2.5 text-sm font-medium">{titleCase(MISSED_LABELS[g.kind])}</h3>
                  <ul className="divide-y text-sm">
                    {g.items.map((m) => (
                      <li key={`${m.label} ${m.extra} ${m.scenarioId}`} className="flex items-baseline gap-4 px-4 py-2">
                        <span className="min-w-0 flex-1">
                          {m.label}
                          {m.scenarioId && !builds && <span className="block truncate text-xs text-muted-foreground">{scenarioTitle.get(m.scenarioId) ?? "A deleted scenario"}</span>}
                          {m.scenarioId && builds && (
                            <Link href={`/a/${slug}/studio/scenarios/${m.scenarioId}`} className="block truncate text-xs text-muted-foreground hover:underline">
                              {scenarioTitle.get(m.scenarioId) ?? "A deleted scenario"}
                            </Link>
                          )}
                        </span>
                        <span className="shrink-0 text-muted-foreground tabular-nums">
                          {m.wrong} of {m.outOf}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
