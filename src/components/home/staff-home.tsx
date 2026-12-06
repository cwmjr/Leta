import Link from "next/link";
import { CheckCircle2Icon, ChevronRightIcon, CircleIcon } from "lucide-react";
import { Stats, tests } from "@/components/insights/figures";
import { PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { getMonthSpend } from "@/lib/ai/usage";
import { formatUsd } from "@/lib/ai/models";
import { listCheckOverview } from "@/lib/compliance/store";
import { budgetState, concerns, count, percentText } from "@/lib/insights/mastery";
import { setupSteps } from "@/lib/insights/setup";
import { getTrainingStatus, listTrainees } from "@/lib/insights/store";
import { waitText, waitingByReviewer } from "@/lib/insights/waiting";
import { mayPublish } from "@/lib/learn/store";
import { reviewQueue } from "@/lib/scenarios/review";
import { listPairings, listSubmissions } from "@/lib/scenarios/store";
import { liveSupportAccess } from "@/lib/support/store";
import type { AgencyContext } from "@/lib/tenant/guards";
import { nowIso } from "@/lib/time";
import { canBuildTraining } from "@/lib/types";

type Notice = { key: string; href: string; title: string; note: React.ReactNode };
const MAX_PEOPLE = 5;

/** What needs an admin or FTO's attention, and how their trainees are doing. */
export async function StaffHome({ ctx: { agency, membership, user }, greeting }: { ctx: AgencyContext; greeting: string }) {
  const base = `/a/${agency.slug}`;
  const isAdmin = membership.role === "admin";
  const now = Date.parse(nowIso());
  const [status, trainees, submissions, pairings, checks, spent, support, setup] = await Promise.all([
    getTrainingStatus(agency.id),
    listTrainees(agency.id),
    listSubmissions(agency.id),
    isAdmin ? listPairings(agency.id) : new Map<string, string[]>(),
    mayPublish(agency, membership.role) ? listCheckOverview(agency.id) : [],
    isAdmin ? getMonthSpend(agency.id) : 0,
    isAdmin ? liveSupportAccess(agency.id) : [],
    isAdmin ? setupSteps(agency.id) : [],
  ]);
  const people = status.each.flatMap((s) => (trainees.has(s.userId) ? [{ ...s, name: trainees.get(s.userId)!.name, concerns: concerns(s, now) }] : []));
  const needLook = people.filter((p) => p.concerns.length).sort((a, b) => b.concerns.length - a.concerns.length || b.overdue - a.overdue || a.name.localeCompare(b.name));
  const tested = people.filter((p) => p.percent !== null);
  const queue = reviewQueue(submissions.filter((s) => s.user_id !== user.id), pairings, isAdmin ? { userId: user.id } : null, now);
  const longest = waitingByReviewer(queue.mine, new Map(), now).longest;
  const live = checks.filter((c) => c.version_status === "published");
  const serious = live.filter((c) => c.high > 0).length;
  const outdated = live.filter((c) => c.outdated_by && c.high === 0).length;
  const budget = Number(agency.ai_monthly_budget_usd);
  const ai = budgetState(spent, budget);
  const unpaired = isAdmin ? people.filter((p) => !pairings.has(p.userId)).length : 0;

  const notices: Notice[] = [
    ...(queue.mine.length ? [{ key: "review", href: `${base}/review`, title: "Review Tests", note: queue.mine.length === 1 ? `1 needs attention, waiting ${waitText(longest)}.` : `${queue.mine.length} need attention, oldest waiting ${waitText(longest)}.` }] : []),
    ...(serious ? [{ key: "serious", href: `${base}/studio/compliance`, title: "Review Lessons and Scenarios", note: `${serious} ${serious === 1 ? "conflicts" : "conflict"} with law or agency policy.` }] : []),
    ...(outdated ? [{ key: "outdated", href: `${base}/studio/compliance`, title: "Recheck Lessons and Scenarios", note: `${outdated} ${outdated === 1 ? "relies" : "rely"} on a source that changed.` }] : []),
    ...(isAdmin && ai !== "ok" ? [{ key: "ai", href: `${base}/admin/ai`, title: ai === "out" ? "AI Budget Used Up" : "AI Budget Almost Used Up", note: `${formatUsd(spent)} of ${formatUsd(budget)} spent. ${ai === "out" ? "AI is off until next month or until your platform admin raises the budget." : "AI stops when it runs out."}` }] : []),
    ...(unpaired ? [{ key: "unpaired", href: `${base}/admin/people?show=unpaired`, title: unpaired === 1 ? "Assign Trainee" : "Assign Trainees", note: `${count(unpaired, "trainee")} ${unpaired === 1 ? "needs" : "need"} an FTO.` }] : []),
    ...support.map((s) => ({
      key: s.id,
      href: `${base}/admin/settings#support`,
      title: "Support Access Is On",
      note: (
        <>
          Until <LocalDate value={s.expires_at} time />
        </>
      ),
    })),
  ];

  return (
    <>
      <PageHeader title={greeting} description={`${agency.name} · ${isAdmin ? "Agency admin" : "FTO"}`} />
      <div className="space-y-8">
        {setup.some((s) => !s.done) && (
          <section aria-labelledby="setup-title" className="space-y-3">
            <h2 id="setup-title" className="text-lg font-semibold">
              Getting Started
            </h2>
            <ol className="divide-y rounded-xl border">
              {setup.map((s) => (
                <li key={s.title} className="flex items-start gap-3 px-4 py-3">
                  {s.done ? <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Done" /> : <CircleIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="To do" />}
                  <div>
                    {s.done ? (
                      <p className="text-sm text-muted-foreground">{s.title}</p>
                    ) : (
                      <>
                        <Link href={`${base}${s.path}`} className="text-sm font-medium hover:underline">
                          {s.title}
                        </Link>
                        <p className="text-xs text-muted-foreground">{s.note}</p>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <section aria-labelledby="attention-title" className="space-y-3">
            <h2 id="attention-title" className="text-lg font-semibold">
              Needs Your Attention
            </h2>
            {notices.length === 0 ? (
              <p className="flex items-center gap-2 rounded-xl border p-4 text-sm">
                <CheckCircle2Icon className="size-4 text-emerald-600" aria-hidden />
                Nothing right now.
              </p>
            ) : (
              <ul className="divide-y rounded-xl border">
                {notices.map((n) => (
                  <li key={n.key}>
                    <Link href={n.href} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{n.title}</span>
                        <span className="block text-xs text-muted-foreground">{n.note}</span>
                      </span>
                      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="look-title" className="space-y-3">
            <h2 id="look-title" className="text-lg font-semibold">
              Trainees to Check On
            </h2>
            {needLook.length === 0 ? (
              <p className="rounded-xl border p-4 text-sm text-muted-foreground">{people.length ? "Everyone is on track." : isAdmin ? "Invite trainees on the People page." : "An agency admin pairs trainees with you."}</p>
            ) : (
              <ul className="divide-y rounded-xl border">
                {needLook.slice(0, MAX_PEOPLE).map((p) => (
                  <li key={p.userId}>
                    <Link href={`${base}/trainees/${p.userId}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{p.name}</span>
                        <span className="block text-xs text-muted-foreground">{p.concerns.join(" · ")}</span>
                      </span>
                      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {needLook.length > MAX_PEOPLE && (
              <Link href={`${base}/trainees`} className="text-sm underline">
                And {needLook.length - MAX_PEOPLE} more
              </Link>
            )}
          </section>
        </div>
        <Stats
          items={[
            { label: isAdmin ? "Trainees" : "My Trainees", value: String(people.length), href: `${base}/trainees` },
            { label: "Average on Tests", value: tested.length ? percentText(tested.reduce((n, p) => n + p.percent! * p.tests, 0) / tested.reduce((n, p) => n + p.tests, 0)) : "–", href: `${base}/trainees/results`, note: tested.length ? tests(tested.reduce((n, p) => n + p.tests, 0)) : "No finished tests yet" },
            { label: "Lessons Finished", value: status.lessons && people.length ? percentText((people.reduce((n, p) => n + p.lessonsDone, 0) / (status.lessons * people.length)) * 100) : "–", note: status.lessons ? `of ${count(status.lessons, "lesson")} each` : "None published yet" },
            { label: "Overdue", value: String(people.filter((p) => p.overdue).length), note: people.some((p) => p.overdue) ? "trainees with work past due" : "Nobody is behind" },
          ]}
        />
        <nav aria-label="Training resources" className="flex flex-wrap gap-x-4 gap-y-2 border-t pt-4 text-sm">
          <Link href={`${base}/learn`} className="underline underline-offset-4">Browse lessons</Link>
          <Link href={`${base}/law`} className="underline underline-offset-4">Look up law</Link>
          {!isAdmin && canBuildTraining(agency, membership.role) && (
            <Link href={`${base}/studio`} className="underline underline-offset-4">Open Studio</Link>
          )}
        </nav>
      </div>
    </>
  );
}
