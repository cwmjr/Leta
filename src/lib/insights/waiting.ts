// How long work waits for a reviewer. Pure.

import { reviewState } from "@/lib/scenarios/review";

const HOUR = 3_600_000;
type Work = Parameters<typeof reviewState>[0] & { user_id: string; assignment_id: string | null; submitted_at: string | null };
export type Waiting = { total: number; /** In hours. */ longest: number; unpaired: number; byReviewer: Map<string, { count: number; longest: number }> };

/** Tests that wait for a decision, by the FTOs they're with. */
export function waitingByReviewer(submissions: Work[], ftosOf: Map<string, string[]>, now: number): Waiting {
  const out: Waiting = { total: 0, longest: 0, unpaired: 0, byReviewer: new Map() };
  for (const s of submissions) {
    if (!s.assignment_id || !s.submitted_at || reviewState(s) !== "waiting") continue;
    const hours = Math.max(0, (now - Date.parse(s.submitted_at)) / HOUR);
    const ftos = ftosOf.get(s.user_id) ?? [];
    out.total++;
    out.longest = Math.max(out.longest, hours);
    if (!ftos.length) out.unpaired++;
    for (const id of ftos) {
      const own = out.byReviewer.get(id) ?? { count: 0, longest: 0 };
      out.byReviewer.set(id, { count: own.count + 1, longest: Math.max(own.longest, hours) });
    }
  }
  return out;
}

/** "under an hour", "5 hours", "3 days" */
export function waitText(hours: number): string {
  if (hours < 1) return "under an hour";
  const [n, unit] = hours < 48 ? [Math.round(hours), "hour"] : [Math.round(hours / 24), "day"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}
