import Link from "next/link";
import { CheckCircle2Icon, ChevronRightIcon } from "lucide-react";
import { LocalDate } from "@/components/shell/local-date";
import { getMonthSpend } from "@/lib/ai/usage";
import { formatUsd } from "@/lib/ai/models";
import { listCheckOverview } from "@/lib/compliance/store";
import { budgetState } from "@/lib/insights/mastery";
import { listTrainees } from "@/lib/insights/store";
import { waitText, waitingByReviewer } from "@/lib/insights/waiting";
import { mayPublish } from "@/lib/learn/store";
import { reviewQueue } from "@/lib/scenarios/review";
import { listPairings, listSubmissions } from "@/lib/scenarios/store";
import { liveSupportAccess } from "@/lib/support/store";
import type { AgencyContext } from "@/lib/tenant/guards";
import { nowIso } from "@/lib/time";
import { cn } from "@/lib/utils";

/** "warn": something is waiting on them. "bad": something is wrong. "info": worth knowing. */
export type Notice = { key: string; href: string; title: string; note: React.ReactNode; tone: "warn" | "bad" | "info" };

/** What needs an admin's or FTO's attention now, most pressing first. */
export async function loadAttention({ agency, membership, user }: AgencyContext): Promise<Notice[]> {
  const base = `/a/${agency.slug}`;
  const isAdmin = membership.role === "admin";
  const now = Date.parse(nowIso());
  const [submissions, pairings, checks, spent, support, trainees] = await Promise.all([
    listSubmissions(agency.id),
    isAdmin ? listPairings(agency.id) : new Map<string, string[]>(),
    mayPublish(agency, membership.role) ? listCheckOverview(agency.id) : [],
    isAdmin ? getMonthSpend(agency.id) : 0,
    isAdmin ? liveSupportAccess(agency.id) : [],
    isAdmin ? listTrainees(agency.id) : new Map(),
  ]);
  const queue = reviewQueue(submissions.filter((s) => s.user_id !== user.id), pairings, isAdmin ? { userId: user.id } : null, now);
  const longest = waitingByReviewer(queue.mine, new Map(), now).longest;
  const live = checks.filter((c) => c.version_status === "published");
  const serious = live.filter((c) => c.high > 0).length;
  const outdated = live.filter((c) => c.outdated_by && c.high === 0).length;
  const budget = Number(agency.ai_monthly_budget_usd);
  const ai = budgetState(spent, budget);
  const unpaired = isAdmin ? [...trainees.keys()].filter((id) => !pairings.has(id)).length : 0;

  return [
    ...(queue.mine.length ? [{ key: "review", href: `${base}/review`, tone: "warn" as const, title: queue.mine.length === 1 ? "1 Test to Review" : `${queue.mine.length} Tests to Review`, note: `The oldest has waited ${waitText(longest)}.` }] : []),
    ...(serious ? [{ key: "serious", href: `${base}/studio/compliance`, tone: "bad" as const, title: "Fix Published Training", note: `${serious} ${serious === 1 ? "conflicts" : "conflict"} with law or your policy.` }] : []),
    ...(outdated ? [{ key: "outdated", href: `${base}/studio/compliance`, tone: "warn" as const, title: "Check Training Again", note: `${outdated} ${outdated === 1 ? "relies" : "rely"} on a source that changed.` }] : []),
    ...(isAdmin && ai !== "ok" ? [{ key: "ai", href: `${base}/admin/ai`, tone: ai === "out" ? ("bad" as const) : ("warn" as const), title: ai === "out" ? "AI Budget Used Up" : "AI Budget Almost Used Up", note: `${formatUsd(spent)} of ${formatUsd(budget)} spent this month.` }] : []),
    ...(unpaired ? [{ key: "unpaired", href: `${base}/admin/people?show=unpaired`, tone: "warn" as const, title: unpaired === 1 ? "1 Trainee Without an FTO" : `${unpaired} Trainees Without an FTO`, note: `Their tests come to admins until ${unpaired === 1 ? "they have" : "they each have"} one.` }] : []),
    ...support.map((s) => ({
      key: s.id,
      href: `${base}/admin/settings#support`,
      tone: "info" as const,
      title: "Support Access Is On",
      note: (
        <>
          Until <LocalDate value={s.expires_at} time />
        </>
      ),
    })),
  ];
}

const TONE: Record<Notice["tone"], string> = {
  warn: "border-l-next-fill",
  bad: "border-l-destructive",
  info: "border-l-primary",
};

/** Notices as cards with a colored edge: amber when something waits on them, red when something is wrong. */
export function AttentionList({ notices, empty = "Nothing needs you right now." }: { notices: Notice[]; empty?: string | null }) {
  if (!notices.length) {
    return empty ? (
      <p className="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm">
        <CheckCircle2Icon className="size-4 text-done" aria-hidden />
        {empty}
      </p>
    ) : null;
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {notices.map((n) => (
        <li key={n.key}>
          <Link href={n.href} className={cn("flex h-full items-center gap-3 rounded-xl border border-l-4 bg-card px-4 py-3 transition-colors hover:bg-accent/40", TONE[n.tone])}>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{n.title}</span>
              <span className="block text-sm text-muted-foreground">{n.note}</span>
            </span>
            <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}

