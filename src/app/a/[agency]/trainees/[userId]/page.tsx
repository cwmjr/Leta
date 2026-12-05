import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CheckCircle2Icon, CircleDotIcon, CircleIcon } from "lucide-react";
import { Meters, Panel, Stats, tests as testCount } from "@/components/insights/figures";
import { LocalDate } from "@/components/shell/local-date";
import { ProgressBar } from "@/components/lesson/progress-bar";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { GOOD, SKILL_LABELS, SKILLS, percentText, weakestFirst } from "@/lib/insights/mastery";
import { getTrainingReport, getTrainingStatus, listObjectives } from "@/lib/insights/store";
import { BLOCK_LABELS, type BlockType } from "@/lib/learn/blocks";
import { isUuid, memberModules } from "@/lib/learn/store";
import type { AttemptResult } from "@/lib/learn/types";
import { listScenarios, listSubmissions } from "@/lib/scenarios/store";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";

export const metadata: Metadata = { title: "Trainee" };

type Props = PageProps<"/a/[agency]/trainees/[userId]">;

export default function TraineePage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

type Attempt = { lesson_id: string; block_id: string; block_type: BlockType; score: number; max_score: number; passed: boolean; created_at: string };
type Writing = { id: string; lesson_id: string; block_id: string; response: { text?: string }; result: AttemptResult; created_at: string };

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, userId } = await params;
  const { agency, membership, user } = await requireMembership(slug, ["admin", "fto"]);
  if (!isUuid(userId)) notFound();
  const supabase = await createClient();

  if (membership.role === "fto") {
    const { data: pair } = await supabase.from("fto_trainees").select("trainee_user_id").eq("agency_id", agency.id).eq("fto_user_id", user.id).eq("trainee_user_id", userId).maybeSingle();
    if (!pair) notFound();
  }
  const { data: member } = await supabase
    .from("memberships")
    .select("user_id, badge_number, cohort:cohorts(name), profile:profiles(full_name, email)")
    .eq("agency_id", agency.id)
    .eq("user_id", userId)
    .eq("role", "trainee")
    .maybeSingle();
  if (!member) notFound();
  const person = member as unknown as { badge_number: string | null; cohort: { name: string } | null; profile: { full_name: string; email: string } | null };

  const [report, status, objectives, { modules, completed, started }, tests, scenarios, finishedRows, attempts, writing] = await Promise.all([
    getTrainingReport(agency.id, { userId }),
    getTrainingStatus(agency.id, { userId }),
    listObjectives(agency.id),
    memberModules(agency.id, userId),
    listSubmissions(agency.id, { userId }),
    listScenarios(agency.id),
    fetchAll<{ lesson_id: string; completed_at: string }>((from, to) =>
      supabase.from("lesson_progress").select("lesson_id, completed_at").eq("agency_id", agency.id).eq("user_id", userId).order("lesson_id").range(from, to),
    ),
    fetchAll<Attempt>((from, to) =>
      supabase
        .from("lesson_attempts")
        .select("lesson_id, block_id, block_type, score, max_score, passed, created_at")
        .eq("agency_id", agency.id)
        .eq("user_id", userId)
        .order("created_at")
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("lesson_attempts")
      .select("id, lesson_id, block_id, response, result, created_at")
      .eq("agency_id", agency.id)
      .eq("user_id", userId)
      .in("block_type", ["practice", "fix_it"])
      .order("created_at", { ascending: false })
      .limit(10)
      .then(({ data }) => (data ?? []) as unknown as Writing[]),
  ]);
  const finishedAt = new Map(finishedRows.map((r) => [r.lesson_id, r.completed_at]));
  const titles = new Map(modules.flatMap((m) => m.lessons.map((l) => [l.id, l.title] as const)));
  // First and latest try at each exercise: the first shows what they knew, the latest where they got to.
  const exercises = new Map<string, { type: BlockType; first: Attempt; last: Attempt; tries: number }[]>();
  for (const a of attempts) {
    const list = exercises.get(a.lesson_id) ?? [];
    const entry = list.find((e) => e.first.block_id === a.block_id);
    if (entry) {
      entry.last = a;
      entry.tries++;
    } else list.push({ type: a.block_type, first: a, last: a, tries: 1 });
    exercises.set(a.lesson_id, list);
  }
  const titleOf = new Map(scenarios.map((s) => [s.id, s.title]));
  const total = modules.reduce((n, m) => n + m.lessons.length, 0);
  const done = modules.reduce((n, m) => n + m.completed, 0);
  const stands = status.each[0];
  const weak = weakestFirst(report.objectives.filter((f) => f.percent < GOOD)).flatMap((f) => {
    const o = objectives.find((x) => x.id === f.id);
    return o ? [{ id: f.id, label: `${o.code} ${o.title}`, percent: f.percent, note: testCount(f.tests) }] : [];
  });

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/a/${slug}/trainees`} className="text-muted-foreground hover:underline">
          ← {membership.role === "fto" ? "My trainees" : "Trainees"}
        </Link>
      </p>
      <PageHeader
        title={person.profile?.full_name || person.profile?.email || "Trainee"}
        description={[person.profile?.email, person.cohort?.name, person.badge_number && `#${person.badge_number}`].filter(Boolean).join(" · ")}
        actions={
          <Link href={`/a/${slug}/test/assignments/new?trainee=${userId}`} className={buttonVariants({ size: "sm" })}>
            Assign work
          </Link>
        }
      />
      <div className="mb-8 max-w-4xl space-y-6">
        <Stats
          items={[
            { label: "Average on tests", value: report.average === null ? "–" : percentText(report.average), note: report.tests ? testCount(report.tests) : "No results yet" },
            { label: "Overdue", value: String(stands?.overdue ?? 0), note: stands?.open ? `of ${stands.open} assigned and unfinished` : "Nothing is open" },
            { label: "Waiting for review", value: String(stands?.waiting ?? 0), note: stands?.returned ? `${stands.returned} sent back for changes` : undefined },
            { label: "Last here", value: stands?.lastActive ? <LocalDate value={stands.lastActive} /> : "Never" },
          ]}
        />
        {report.tests > 0 && (
          <div className="grid items-start gap-6 md:grid-cols-2">
            <Panel id="skills" title="By skill">
              <Meters items={SKILLS.flatMap((id) => report.skills.filter((s) => s.id === id)).map((s) => ({ id: s.id, label: SKILL_LABELS[s.id], percent: s.percent, note: testCount(s.tests) }))} empty="Nothing has been scored yet." />
            </Panel>
            <Panel id="weak" title="Objectives to work on" note={weak.length > 6 ? "The six weakest." : undefined}>
              <Meters items={weak.slice(0, 6)} empty={report.objectives.length ? `Every objective tested so far is at ${GOOD}% or better.` : "The tests so far aren't linked to objectives."} />
            </Panel>
          </div>
        )}
      </div>
      {tests.length > 0 && (
        <section aria-labelledby="tests-title" className="mb-8 max-w-4xl space-y-2">
          <h2 id="tests-title" className="font-semibold">
            Scenarios
          </h2>
          <ul className="divide-y rounded-xl border text-sm">
            {tests.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
                <span className="min-w-48 flex-1">
                  {t.handIns > 0 ? (
                    <Link href={`/a/${slug}/review/${t.id}`} className="font-medium hover:underline">
                      {titleOf.get(t.scenario_id) ?? "A deleted scenario"}
                    </Link>
                  ) : (
                    <span className="font-medium">{titleOf.get(t.scenario_id) ?? "A deleted scenario"}</span>
                  )}
                  <span className="text-muted-foreground">
                    {t.assignment_id ? "" : " · practice"}
                    {t.attempt_no > 1 && ` · try ${t.attempt_no}`}
                  </span>
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {t.status === "in_progress" ? (t.returned_at ? "Sent back for changes" : "Working on it") : t.grade?.percent != null ? `${Math.round(t.grade.percent)}%${t.grade.waiting ? ` so far, ${t.grade.waiting} to score` : ""}` : "Not scored yet"}
                </span>
                <span className="w-28 text-right text-xs text-muted-foreground">
                  <LocalDate value={t.submitted_at ?? t.started_at} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {modules.length === 0 ? (
        <EmptyState icon={CircleIcon} title="No lessons published yet">
          Their progress will show here once your agency publishes a module.
        </EmptyState>
      ) : (
        <div className="max-w-4xl space-y-8">
          <div className="space-y-1.5">
            <p className="text-sm text-muted-foreground">
              {done} of {total} lessons finished
            </p>
            <ProgressBar value={done} max={total} label="Lessons finished" />
          </div>
          {modules.map((m) => (
            <section key={m.module.id} aria-labelledby={`module-${m.module.id}`} className="space-y-2">
              <h2 id={`module-${m.module.id}`} className="flex items-baseline gap-3 font-semibold">
                <span className="flex-1">{m.module.title}</span>
                <span className="text-xs font-normal text-muted-foreground">
                  {m.completed} of {m.lessons.length}
                </span>
              </h2>
              <ul className="divide-y rounded-xl border text-sm">
                {m.lessons.map((lesson) => {
                  const isDone = completed.has(lesson.id);
                  const Icon = isDone ? CheckCircle2Icon : started.has(lesson.id) ? CircleDotIcon : CircleIcon;
                  const at = finishedAt.get(lesson.id);
                  return (
                    <li key={lesson.id} className="flex items-start gap-3 px-4 py-2.5">
                      <Icon className={`mt-0.5 size-4 shrink-0 ${isDone ? "text-emerald-600" : "text-muted-foreground"}`} aria-label={isDone ? "Finished" : started.has(lesson.id) ? "Started" : "Not started"} />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{lesson.title}</p>
                        {(exercises.get(lesson.id) ?? []).map((e) => (
                          <p key={e.first.block_id} className="text-xs text-muted-foreground">
                            {BLOCK_LABELS[e.type] ?? "Exercise"}:{" "}
                            {Number(e.first.max_score) > 0 ? (
                              <>
                                {Number(e.first.score)} of {Number(e.first.max_score)} on the first try
                                {e.tries > 1 && `, ${Number(e.last.score)} of ${Number(e.last.max_score)} after ${e.tries} tries`}
                              </>
                            ) : (
                              <>handed in{e.tries > 1 && ` ${e.tries} times`}</>
                            )}
                          </p>
                        ))}
                      </div>
                      {at && (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          <LocalDate value={at} />
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {writing.length > 0 && (
            <section aria-labelledby="writing-title" className="space-y-2">
              <h2 id="writing-title" className="font-semibold">
                Latest writing
              </h2>
              <ul className="space-y-2">
                {writing.map((w) => {
                  const feedback = w.result.type === "practice" || w.result.type === "fix_it" ? w.result.feedback : null;
                  return (
                    <li key={w.id} className="rounded-lg border text-sm">
                      <details>
                        <summary className="flex cursor-pointer flex-wrap items-baseline gap-2 px-4 py-2.5">
                          <span className="flex-1 font-medium">{titles.get(w.lesson_id) ?? "A lesson that's no longer published"}</span>
                          <span className="text-xs text-muted-foreground">
                            <LocalDate value={w.created_at} />
                          </span>
                        </summary>
                        <div className="space-y-3 border-t px-4 py-3">
                          <p className="leading-relaxed whitespace-pre-line">{w.response.text}</p>
                          {feedback && (
                            <div className="space-y-1 border-l-2 pl-3 text-muted-foreground">
                              <p>AI feedback: {feedback.strength}</p>
                              <p>To work on: {feedback.next}</p>
                            </div>
                          )}
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}
    </>
  );
}
