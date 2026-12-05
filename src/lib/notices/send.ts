import "server-only";
import { formatUsd } from "@/lib/ai/models";
import { getMonthSpend } from "@/lib/ai/usage";
import { siteUrl } from "@/lib/env";
import { reviewQueue } from "@/lib/scenarios/review";
import { createAdminClient } from "@/lib/supabase/admin";
import { newWorkEmail, reviewBackEmail, summaryEmail, waitingEmail, type Agency, type Email } from "./compose";
import { sendEmail } from "./mail";

// Who gets which email, and when. The server sends them with its secret key: trainees can't read each other's
// addresses, and nobody may read the log. Each notice is recorded before it's sent, so a run that's retried, or
// two that overlap, never send the same one twice.

type Kind = "new_work" | "review_back" | "reviews" | "summary";
type Setting = "new_work" | "reviews" | "summary";
const SETTING: Record<Kind, Setting> = { new_work: "new_work", review_back: "new_work", reviews: "reviews", summary: "summary" };
type Person = { id: string; email: string; name: string; wants: Record<Setting, boolean> };

const DAY = 86_400_000;

async function people(ids: string[]): Promise<Map<string, Person>> {
  if (!ids.length) return new Map();
  const db = createAdminClient();
  const [{ data: profiles }, { data: settings }] = await Promise.all([
    db.from("profiles").select("id, email, full_name").in("id", ids),
    db.from("notice_settings").select("user_id, new_work, reviews, summary").in("user_id", ids),
  ]);
  const chosen = new Map((settings ?? []).map((s) => [s.user_id as string, s]));
  return new Map(
    (profiles ?? []).map((p) => {
      const s = chosen.get(p.id);
      // Nothing chosen yet: every email.
      return [p.id as string, { id: p.id, email: p.email, name: p.full_name || "", wants: { new_work: s?.new_work ?? true, reviews: s?.reviews ?? true, summary: s?.summary ?? true } }];
    }),
  );
}

async function deliver(person: Person, agencyId: string, kind: Kind, ref: string, write: (p: Person) => Email): Promise<boolean> {
  if (!person.wants[SETTING[kind]] || !person.email) return false;
  const db = createAdminClient();
  const { error } = await db.from("notice_log").insert({ user_id: person.id, agency_id: agencyId, kind, ref });
  if (error) {
    // Already sent: fine. Anything else is worth knowing about.
    if (error.code !== "23505") console.error(`Couldn't record a ${kind} notice`, error.message);
    return false;
  }
  const sent = await sendEmail(person.email, write(person), `${siteUrl()}/account/notifications`);
  // Not sent: forget it, so it can go next time.
  if (!sent) await db.from("notice_log").delete().eq("user_id", person.id).eq("kind", kind).eq("ref", ref);
  return sent;
}

async function getAgency(agencyId: string): Promise<(Agency & { id: string; budget: number }) | null> {
  const { data } = await createAdminClient().from("agencies").select("id, name, slug, state, status, ai_monthly_budget_usd").eq("id", agencyId).maybeSingle();
  return data && data.status === "active" ? { id: data.id, name: data.name, slug: data.slug, state: data.state, budget: Number(data.ai_monthly_budget_usd) } : null;
}

/** Only people who can sign in: an invitation is email enough, and people without access get nothing. */
async function activeMembers(agencyId: string, userIds?: string[]): Promise<{ user_id: string; role: string }[]> {
  let query = createAdminClient().from("memberships").select("user_id, role").eq("agency_id", agencyId).eq("status", "active");
  if (userIds) query = query.in("user_id", userIds);
  const { data } = await query;
  return (data ?? []) as { user_id: string; role: string }[];
}

/** Tells trainees about work just assigned to them. */
export async function noticeNewWork(agencyId: string, assignmentId: string, traineeIds: string[]): Promise<number> {
  if (!traineeIds.length) return 0;
  const agency = await getAgency(agencyId);
  if (!agency) return 0;
  const { data: assignment } = await createAdminClient().from("assignments").select("title, opens_at, due_at, archived_at").eq("agency_id", agencyId).eq("id", assignmentId).maybeSingle();
  if (!assignment || assignment.archived_at) return 0;
  const members = await activeMembers(agencyId, traineeIds);
  const who = await people(members.filter((m) => m.role === "trainee").map((m) => m.user_id));
  const site = siteUrl();
  let sent = 0;
  for (const person of who.values()) {
    if (await deliver(person, agencyId, "new_work", assignmentId, (p) => newWorkEmail({ to: p.name, agency, title: assignment.title, opensAt: assignment.opens_at, dueAt: assignment.due_at, site }))) sent++;
  }
  return sent;
}

/** Tells a trainee that a reviewer approved their test or sent it back. */
export async function noticeReviewBack(agencyId: string, submissionId: string, versionId: string, decision: "approved" | "returned", reviewerId: string): Promise<boolean> {
  const agency = await getAgency(agencyId);
  if (!agency) return false;
  const db = createAdminClient();
  const { data: submission } = await db.from("submissions").select("user_id, scenario_id").eq("agency_id", agencyId).eq("id", submissionId).maybeSingle();
  if (!submission) return false;
  const [{ data: scenario }, members, who] = await Promise.all([
    db.from("scenarios").select("title").eq("agency_id", agencyId).eq("id", submission.scenario_id).maybeSingle(),
    activeMembers(agencyId, [submission.user_id]),
    people([submission.user_id, reviewerId]),
  ]);
  const trainee = who.get(submission.user_id);
  if (!trainee || !members.length) return false;
  const reviewer = who.get(reviewerId)?.name || null;
  return deliver(trainee, agencyId, "review_back", `${versionId}:${decision}`, (p) =>
    reviewBackEmail({ to: p.name, agency, scenario: scenario?.title ?? "Your test", reviewer, decision, submissionId, site: siteUrl() }),
  );
}

type Waiting = { id: string; user_id: string; scenario_id: string; assignment_id: string | null; status: string; results: string; submitted_at: string | null; released_at: string | null; returned_at: string | null };

/**
 * Once a day: each reviewer's list of tests waiting for them, and on Mondays each admin's summary of the week.
 * `now` is for tests.
 */
export async function sendDailyNotices(now = Date.now()): Promise<{ agencies: number; reviews: number; summaries: number }> {
  const db = createAdminClient();
  const { data: agencies } = await db.from("agencies").select("id").eq("status", "active");
  const day = new Date(now).toISOString().slice(0, 10);
  const monday = new Date(now).getUTCDay() === 1;
  const out = { agencies: 0, reviews: 0, summaries: 0 };
  for (const { id: agencyId } of agencies ?? []) {
    const agency = await getAgency(agencyId);
    if (!agency) continue;
    out.agencies++;
    const [members, { data: waitingRows }, { data: pairRows }] = await Promise.all([
      activeMembers(agencyId),
      db
        .from("submissions")
        .select("id, user_id, scenario_id, assignment_id, status, results, submitted_at, released_at, returned_at")
        .eq("agency_id", agencyId)
        .eq("status", "submitted")
        .eq("results", "after_review")
        .is("released_at", null)
        .not("assignment_id", "is", null)
        .limit(2000),
      db.from("fto_trainees").select("fto_user_id, trainee_user_id").eq("agency_id", agencyId),
    ]);
    const waiting = (waitingRows ?? []) as Waiting[];
    const pairings = new Map<string, string[]>();
    for (const p of pairRows ?? []) pairings.set(p.trainee_user_id, [...(pairings.get(p.trainee_user_id) ?? []), p.fto_user_id]);
    const staff = members.filter((m) => m.role === "fto" || m.role === "admin");
    const admins = members.filter((m) => m.role === "admin");
    const trainees = members.filter((m) => m.role === "trainee");
    if (!staff.length) continue;

    // The morning list: what's waiting for each of them, worked out the way the Review page does.
    if (waiting.length) {
      const [{ data: scenarios }, who] = await Promise.all([
        db.from("scenarios").select("id, title").eq("agency_id", agencyId).in("id", [...new Set(waiting.map((w) => w.scenario_id))]),
        people([...new Set([...staff.map((s) => s.user_id), ...waiting.map((w) => w.user_id)])]),
      ]);
      const title = new Map((scenarios ?? []).map((s) => [s.id as string, s.title as string]));
      for (const member of staff) {
        const reviewer = who.get(member.user_id);
        if (!reviewer) continue;
        const theirs = waiting.filter((w) => w.user_id !== member.user_id && (member.role === "admin" || (pairings.get(w.user_id) ?? []).includes(member.user_id)));
        const mine = reviewQueue(theirs, pairings, member.role === "admin" ? { userId: member.user_id } : null, now).mine;
        if (!mine.length) continue;
        const items = mine.map((w) => ({ trainee: who.get(w.user_id)?.name || "A trainee", scenario: title.get(w.scenario_id) ?? "A scenario", days: Math.floor((now - Date.parse(w.submitted_at ?? "")) / DAY) }));
        if (await deliver(reviewer, agencyId, "reviews", `${agencyId}:${day}`, (p) => waitingEmail({ to: p.name, agency, items, site: siteUrl() }))) out.reviews++;
      }
    }

    // Monday's summary for admins, when there are trainees to sum up.
    if (monday && admins.length && trainees.length) {
      const since = new Date(now - 7 * DAY).toISOString();
      const [{ count: handedIn }, { count: reviewed }, spent, who] = await Promise.all([
        db.from("submission_versions").select("id", { count: "exact", head: true }).eq("agency_id", agencyId).gte("submitted_at", since),
        db.from("submission_reviews").select("submission_version_id", { count: "exact", head: true }).eq("agency_id", agencyId).gte("decided_at", since),
        getMonthSpend(agencyId),
        people(admins.map((a) => a.user_id)),
      ]);
      const unpaired = trainees.filter((t) => !pairings.has(t.user_id)).length;
      const week = `${new Date(now).getUTCFullYear()}-${day.slice(5)}`;
      for (const person of who.values()) {
        if (
          await deliver(person, agencyId, "summary", `${agencyId}:${week}`, (p) =>
            summaryEmail({ to: p.name, agency, handedIn: handedIn ?? 0, reviewed: reviewed ?? 0, waiting: waiting.length, unpaired, aiSpent: formatUsd(spent), aiBudget: formatUsd(agency.budget), site: siteUrl() }),
          )
        )
          out.summaries++;
      }
    }
  }
  return out;
}
