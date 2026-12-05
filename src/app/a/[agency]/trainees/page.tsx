import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { UsersIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CohortFilter } from "@/components/insights/cohort-filter";
import { tests } from "@/components/insights/figures";
import { ProgressBar } from "@/components/lesson/progress-bar";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { concerns, percentText } from "@/lib/insights/mastery";
import { cohortScope } from "@/lib/insights/scope";
import { getTrainingStatus, listTrainees } from "@/lib/insights/store";
import { requireMembership } from "@/lib/tenant/guards";
import { nowIso } from "@/lib/time";

export const metadata: Metadata = { title: "Trainees" };

type Props = PageProps<"/a/[agency]/trainees">;

export default function TraineesPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const { agency: slug } = await params;
  const { agency, membership } = await requireMembership(slug, ["admin", "fto"]);
  const isFto = membership.role === "fto";
  const { cohorts, cohort } = await cohortScope(agency.id, searchParams);
  const [status, trainees] = await Promise.all([getTrainingStatus(agency.id, { cohortId: cohort?.id }), listTrainees(agency.id)]);
  const now = Date.parse(nowIso());
  const rows = status.each
    .flatMap((s) => {
      const person = trainees.get(s.userId);
      return person ? [{ ...s, person, concerns: concerns(s, now) }] : [];
    })
    // Whoever needs a look comes first.
    .sort((a, b) => b.concerns.length - a.concerns.length || b.overdue - a.overdue || a.person.name.localeCompare(b.person.name));

  return (
    <>
      <PageHeader title={isFto ? "My trainees" : "Trainees"} description={isFto ? "Trainees an agency admin has paired with you. Whoever needs a look comes first." : "Whoever needs a look comes first."} actions={<CohortFilter cohorts={cohorts} current={cohort?.id ?? null} />} />
      {rows.length === 0 ? (
        <EmptyState icon={UsersIcon} title={cohort ? "Nobody in this cohort" : "No trainees yet"}>
          {cohort ? "Choose another one, or everyone." : isFto ? "An agency admin pairs trainees with you on the FTO pairings page." : "Invite trainees on the People page."}
        </EmptyState>
      ) : (
        <div className="overflow-hidden rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead className="hidden md:table-cell">Lessons</TableHead>
                <TableHead className="text-right">Tests</TableHead>
                <TableHead>To do</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Last here</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ person, ...s }) => (
                <TableRow key={person.id}>
                  <TableCell>
                    <Link href={`/a/${slug}/trainees/${person.id}`} className="font-medium hover:underline">
                      {person.name}
                    </Link>
                    <div className="text-xs text-muted-foreground">{[person.cohort, person.badge && `#${person.badge}`].filter(Boolean).join(" · ") || person.email}</div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    {status.lessons === 0 ? (
                      <span className="text-muted-foreground">None published</span>
                    ) : (
                      <div className="w-32 space-y-1">
                        <p className="text-xs text-muted-foreground">
                          {s.lessonsDone} of {status.lessons}
                        </p>
                        <ProgressBar value={s.lessonsDone} max={status.lessons} label={`Lessons finished by ${person.name}`} />
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {s.percent === null ? (
                      <span className="text-muted-foreground">None yet</span>
                    ) : (
                      <>
                        <span className="font-medium">{percentText(s.percent)}</span>
                        <span className="block text-xs text-muted-foreground">{tests(s.tests)}</span>
                      </>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {s.concerns.map((c) => (
                        <Badge key={c} variant={c.endsWith("overdue") ? "destructive" : "outline"}>
                          {c}
                        </Badge>
                      ))}
                      {s.returned > 0 && <Badge variant="outline">{s.returned} to change</Badge>}
                      {s.waiting > 0 && <Badge variant="secondary">{s.waiting} to review</Badge>}
                      {s.open > s.overdue && (
                        <span className="text-xs text-muted-foreground">
                          {s.open - s.overdue} open
                          {s.nextDue && (
                            <>
                              , next due <LocalDate value={s.nextDue} />
                            </>
                          )}
                        </span>
                      )}
                      {!s.concerns.length && !s.open && !s.waiting && !s.returned && <span className="text-xs text-muted-foreground">Nothing</span>}
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-right text-sm text-muted-foreground lg:table-cell">{s.lastActive ? <LocalDate value={s.lastActive} /> : "Never"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
