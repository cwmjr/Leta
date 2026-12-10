// What each notice email says. Pure, so it can be unit-tested; sending is in send.ts.

import { DEMO_SOURCE_LABELS, OFFICER_RANGES, type DemoRequest } from "@/lib/demo-request-types";

export type Email = { subject: string; text: string; html: string };
export type Agency = { name: string; slug: string; state: string | null };

/** Each US state's main time zone, so a due time reads the way the agency's clock shows it. */
const ZONES: Record<string, string> = {
  AL: "America/Chicago", AK: "America/Anchorage", AZ: "America/Phoenix", AR: "America/Chicago", CA: "America/Los_Angeles", CO: "America/Denver", CT: "America/New_York", DE: "America/New_York", DC: "America/New_York", FL: "America/New_York",
  GA: "America/New_York", HI: "Pacific/Honolulu", ID: "America/Boise", IL: "America/Chicago", IN: "America/Indiana/Indianapolis", IA: "America/Chicago", KS: "America/Chicago", KY: "America/New_York", LA: "America/Chicago", ME: "America/New_York",
  MD: "America/New_York", MA: "America/New_York", MI: "America/Detroit", MN: "America/Chicago", MS: "America/Chicago", MO: "America/Chicago", MT: "America/Denver", NE: "America/Chicago", NV: "America/Los_Angeles", NH: "America/New_York",
  NJ: "America/New_York", NM: "America/Denver", NY: "America/New_York", NC: "America/New_York", ND: "America/Chicago", OH: "America/New_York", OK: "America/Chicago", OR: "America/Los_Angeles", PA: "America/New_York", RI: "America/New_York",
  SC: "America/New_York", SD: "America/Chicago", TN: "America/Chicago", TX: "America/Chicago", UT: "America/Denver", VT: "America/New_York", VA: "America/New_York", WA: "America/Los_Angeles", WV: "America/New_York", WI: "America/Chicago", WY: "America/Denver",
  PR: "America/Puerto_Rico", GU: "Pacific/Guam",
};

/** "Friday, December 12 at 5:00 PM MST", in the agency's state's time. */
export function when(iso: string, state: string | null): string {
  const timeZone = ZONES[(state ?? "").toUpperCase()] ?? "UTC";
  return new Date(iso).toLocaleString("en-US", { timeZone, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).replace(/, (\d+:\d+)/, " at $1");
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const firstName = (name: string) => name.trim().split(/\s+/)[0] || "there";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One email from paragraphs and a link, as text and as simple HTML. */
function email(subject: string, to: string, paragraphs: string[], link: { label: string; url: string }, why: string, settingsUrl: string, list?: string[]): Email {
  const text = [
    `Hi ${firstName(to)},`,
    ...paragraphs,
    ...(list?.length ? [list.map((l) => `- ${l}`).join("\n")] : []),
    `${link.label}: ${link.url}`,
    `--\n${why} Choose which emails you get: ${settingsUrl}`,
  ].join("\n\n");
  const p = (s: string) => `<p style="margin:0 0 16px">${escape(s)}</p>`;
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f7f9;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f2933;font-size:15px;line-height:1.5">
<div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e3e6ea;border-radius:12px;padding:24px">
${p(`Hi ${firstName(to)},`)}${paragraphs.map(p).join("")}${list?.length ? `<ul style="margin:0 0 16px;padding-left:20px">${list.map((l) => `<li>${escape(l)}</li>`).join("")}</ul>` : ""}
<p style="margin:24px 0"><a href="${escape(link.url)}" style="display:inline-block;background:#1e3a5f;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600">${escape(link.label)}</a></p>
</div>
<p style="max-width:560px;margin:16px auto 0;font-size:12px;color:#5f6b7a">${escape(why)} <a href="${escape(settingsUrl)}" style="color:#5f6b7a">Choose which emails you get</a>.</p>
</body></html>`;
  return { subject, text, html };
}

/** A trainee has new work. */
export function newWorkEmail(o: { to: string; agency: Agency; title: string; opensAt: string | null; dueAt: string | null; site: string }): Email {
  const timing = [o.opensAt && Date.parse(o.opensAt) > Date.now() ? `It opens ${when(o.opensAt, o.agency.state)}.` : "", o.dueAt ? `It's due ${when(o.dueAt, o.agency.state)}.` : ""].filter(Boolean).join(" ");
  return email(
    `New work: ${o.title}`,
    o.to,
    [`You have new work in ${o.agency.name}: "${o.title}".${timing ? ` ${timing}` : ""}`],
    { label: "Open it in Elassan", url: `${o.site}/a/${o.agency.slug}/test` },
    `You get this because you're a trainee at ${o.agency.name}.`,
    `${o.site}/account/notifications`,
  );
}

/** A reviewer approved a trainee's test, or sent it back. */
export function reviewBackEmail(o: { to: string; agency: Agency; scenario: string; reviewer: string | null; decision: "approved" | "returned"; submissionId: string; site: string }): Email {
  const who = o.reviewer ?? "Your reviewer";
  const url = `${o.site}/a/${o.agency.slug}/test/work/${o.submissionId}`;
  return o.decision === "returned"
    ? email(
        `Changes asked for: ${o.scenario}`,
        o.to,
        [`${who} sent "${o.scenario}" back for changes. Read their comments, change what they asked for, and hand it in again.`],
        { label: "See their comments", url },
        `You get this because you're a trainee at ${o.agency.name}.`,
        `${o.site}/account/notifications`,
      )
    : email(
        `Your results: ${o.scenario}`,
        o.to,
        [`${who} reviewed "${o.scenario}". Your results and their comments are ready.`],
        { label: "See your results", url },
        `You get this because you're a trainee at ${o.agency.name}.`,
        `${o.site}/account/notifications`,
      );
}

/**
 * Someone who already signs in to Elassan was added to another agency. New people get Supabase's invitation
 * instead, which sets their password; this one only needs to say where and as what.
 */
const AS_ROLE = { admin: "an agency admin", fto: "an FTO", trainee: "a trainee" } as const;

export function addedEmail(o: { to: string; agency: Agency; role: keyof typeof AS_ROLE; invitedBy: string | null; site: string }): Email {
  const who = o.invitedBy ? `${o.invitedBy} added you` : "You've been added";
  return email(
    `You've been added to ${o.agency.name}`,
    o.to,
    [`${who} to ${o.agency.name} on Elassan as ${AS_ROLE[o.role]}. Sign in as you usually do, and choose ${o.agency.name} from your agencies.`],
    { label: `Open ${o.agency.name}`, url: `${o.site}/a/${o.agency.slug}` },
    `You get this because an admin of ${o.agency.name} added you.`,
    `${o.site}/account/notifications`,
  );
}

/** Someone asked for a demo from the homepage or a public demo link. For platform admins. */
export function demoRequestEmail(o: { to: string; request: Pick<DemoRequest, "name" | "email" | "phone" | "agency" | "title" | "state" | "officers" | "message" | "source" | "source_title">; site: string }): Email {
  const r = o.request;
  const where = r.source === "share" && r.source_title ? `${DEMO_SOURCE_LABELS.share}: ${r.source_title}` : DEMO_SOURCE_LABELS[r.source];
  return email(
    `Demo request: ${r.agency}`,
    o.to,
    [`${r.name}${r.title ? `, ${r.title},` : ""} asked for a demo for ${r.agency}${r.state ? ` (${r.state})` : ""}. Reply to them at ${r.email}.`, ...(r.message ? [`They wrote: "${r.message}"`] : [])],
    { label: "See every request", url: `${o.site}/platform/requests` },
    "You get this because you're a platform admin of Elassan.",
    `${o.site}/account/notifications`,
    [`Email: ${r.email}`, ...(r.phone ? [`Phone: ${r.phone}`] : []), ...(r.officers ? [`Sworn officers: ${OFFICER_RANGES[r.officers]}`] : []), `From: ${where}`],
  );
}

/** The morning list for a reviewer. */
export function waitingEmail(o: { to: string; agency: Agency; items: { trainee: string; scenario: string; days: number }[]; site: string }): Email {
  const shown = o.items.slice(0, 10);
  const list = [
    ...shown.map((i) => `${i.trainee}: ${i.scenario} (${i.days < 1 ? "handed in today" : `waiting ${plural(i.days, "day")}`})`),
    ...(o.items.length > shown.length ? [`and ${o.items.length - shown.length} more`] : []),
  ];
  return email(
    `${plural(o.items.length, "test")} to review`,
    o.to,
    [`${o.items.length === 1 ? "A test is" : `${plural(o.items.length, "test")} are`} waiting for you in ${o.agency.name}, the longest first:`],
    { label: "Open Review", url: `${o.site}/a/${o.agency.slug}/review` },
    `You get this each morning that tests are waiting for you.`,
    `${o.site}/account/notifications`,
    list,
  );
}

/** Monday's summary for an agency admin. */
export function summaryEmail(o: { to: string; agency: Agency; handedIn: number; reviewed: number; waiting: number; unpaired: number; aiSpent: string; aiBudget: string; site: string }): Email {
  const lines = [
    `${plural(o.handedIn, "test")} handed in, and ${plural(o.reviewed, "review")} finished.`,
    `${o.waiting === 0 ? "Nothing is" : `${plural(o.waiting, "test")} ${o.waiting === 1 ? "is" : "are"}`} waiting for review now.`,
    ...(o.unpaired ? [`${plural(o.unpaired, "trainee")} ${o.unpaired === 1 ? "has" : "have"} no FTO, so their tests come to admins.`] : []),
    `AI this month: ${o.aiSpent} of ${o.aiBudget}.`,
  ];
  return email(
    `${o.agency.name}: your week in Elassan`,
    o.to,
    ["Here's the past week:"],
    { label: "Open Elassan", url: `${o.site}/a/${o.agency.slug}` },
    `You get this on Mondays because you're an admin of ${o.agency.name}.`,
    `${o.site}/account/notifications`,
    lines,
  );
}
