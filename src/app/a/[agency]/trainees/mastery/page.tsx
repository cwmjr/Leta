import type { Metadata } from "next";
import { Suspense } from "react";
import { Grid3x3Icon } from "lucide-react";
import { CohortFilter } from "@/components/insights/cohort-filter";
import { MasteryGrid, tests, type GridColumn, type GridRow } from "@/components/insights/figures";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { SKILL_LABELS, SKILLS, percentText } from "@/lib/insights/mastery";
import { cohortScope } from "@/lib/insights/scope";
import { getTrainingReport, listObjectives, listTrainees } from "@/lib/insights/store";
import { requireMembership } from "@/lib/tenant/guards";

export const metadata: Metadata = { title: "Mastery" };

type Props = PageProps<"/a/[agency]/trainees/mastery">;

export default function MasteryPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin", "fto"]);
  const { cohorts, cohort } = await cohortScope(agency.id, searchParams);
  const [report, objectives, trainees] = await Promise.all([getTrainingReport(agency.id, { cohortId: cohort?.id }), listObjectives(agency.id), listTrainees(agency.id)]);
  const tested = new Set(report.objectives.map((o) => o.id));
  const people = report.each.flatMap((e) => (trainees.has(e.userId) ? [{ ...e, person: trainees.get(e.userId)! }] : [])).sort((a, b) => a.person.name.localeCompare(b.person.name));
  const rows = (cells: (e: (typeof people)[number]) => GridRow["cells"]): GridRow[] => people.map((e) => ({ id: e.userId, name: e.person.name, href: `/a/${slug}/trainees/${e.userId}`, note: `${percentText(e.percent)} over ${tests(e.tests)}`, cells: cells(e) }));
  const skills: GridColumn[] = SKILLS.filter((s) => report.skills.some((x) => x.id === s)).map((s) => ({ id: s, short: SKILL_LABELS[s], title: SKILL_LABELS[s] }));
  const columns: GridColumn[] = objectives.filter((o) => tested.has(o.id)).map((o) => ({ id: o.id, short: o.code, title: `${o.code} ${o.title}` }));

  return (
    <>
      <PageHeader title="Mastery" description="Each trainee's share of the points on finished tests." actions={<CohortFilter cohorts={cohorts} current={cohort?.id ?? null} />} />
      {people.length === 0 ? (
        <EmptyState icon={Grid3x3Icon} title="No finished tests yet">
          Each trainee shows up here once they have the results of an assigned scenario.
        </EmptyState>
      ) : (
        <div className="space-y-10">
          <section aria-labelledby="skills-title" className="space-y-3">
            <h2 id="skills-title" className="text-lg font-semibold">
              By skill
            </h2>
            <MasteryGrid caption="Trainees by skill, in percent" columns={skills} rows={rows((e) => e.skills)} />
          </section>
          <section aria-labelledby="objectives-title" className="space-y-3">
            <h2 id="objectives-title" className="text-lg font-semibold">
              By objective
            </h2>
            {columns.length === 0 ? (
              <p className="text-sm text-muted-foreground">The tests so far aren&apos;t linked to objectives. Choose them in each scenario&apos;s details.</p>
            ) : (
              <>
                <MasteryGrid caption="Trainees by objective, in percent" columns={columns} rows={rows((e) => e.objectives)} />
                <details className="text-sm">
                  <summary className="cursor-pointer font-medium">What the codes stand for</summary>
                  <ul className="mt-2 space-y-1 text-muted-foreground">
                    {columns.map((c) => (
                      <li key={c.id}>{c.title}</li>
                    ))}
                  </ul>
                </details>
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}
