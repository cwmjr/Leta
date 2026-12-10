"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { inviteContext, inviteToAgency, resendInvite } from "@/lib/invites";
import { MAX_LISTED } from "@/lib/invite-list";
import { mapLimit } from "@/lib/map-limit";
import { recordAudit } from "@/lib/audit";
import type { ActionState } from "@/lib/types";

const roleSchema = z.enum(["admin", "fto", "trainee"]);

const inviteSchema = z.object({
  fullName: z.string().trim().min(2, "Enter their full name.").max(120),
  email: z.email("Enter a valid email address.").trim(),
  role: roleSchema,
  cohortId: z.uuid().optional().or(z.literal("")),
  ftoUserId: z.uuid().optional().or(z.literal("")),
  badgeNumber: z.string().trim().max(40).optional(),
});

function fieldErrors(error: z.ZodError) {
  const out: Record<string, string> = {};
  for (const issue of error.issues) out[String(issue.path[0])] ??= issue.message;
  return out;
}

export async function inviteMember(
  slug: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { user, agency } = await requireMembership(slug, ["admin"]);
  const parsed = inviteSchema.safeParse({
    fullName: formData.get("fullName"),
    email: String(formData.get("email") ?? "").trim(),
    role: formData.get("role"),
    cohortId: formData.get("cohortId") ?? "",
    ftoUserId: formData.get("ftoUserId") ?? "",
    badgeNumber: formData.get("badgeNumber") ?? "",
  });
  if (!parsed.success) return { ok: false, fieldErrors: fieldErrors(parsed.error) };

  const result = await inviteToAgency({
    agencyId: agency.id,
    email: parsed.data.email,
    fullName: parsed.data.fullName,
    role: parsed.data.role,
    cohortId: parsed.data.cohortId || null,
    badgeNumber: parsed.data.badgeNumber || null,
    invitedBy: user.id,
  });
  if (!result.ok) return { ok: false, message: result.message };

  let paired = "";
  if (parsed.data.role === "trainee" && parsed.data.ftoUserId) {
    const pair = await addPairs(agency.id, user.id, parsed.data.ftoUserId, [result.userId]);
    paired = pair.ok ? " They're paired with their FTO." : " Pair them with an FTO from the list: that didn't work.";
  }
  revalidatePath(`/a/${slug}/admin/people`);
  return {
    ok: true,
    message:
      (result.outcome === "added"
        ? `${parsed.data.fullName} already has an Elassan login, so they've been added and can sign in now. They've been emailed to say so.`
        : `Invitation sent to ${parsed.data.email}. The link lasts 24 hours.`) + paired,
  };
}

const listSchema = z.object({
  people: z
    .array(
      z.object({
        name: z.string().trim().max(120),
        email: z.email().trim().toLowerCase(),
        badge: z.string().trim().max(40).nullable(),
      }),
    )
    .min(1, "Add at least one person.")
    .max(MAX_LISTED, `Invite at most ${MAX_LISTED} people at a time.`),
  role: roleSchema,
  cohortId: z.uuid().nullable(),
  ftoUserId: z.uuid().nullable(),
});

/** What happened to each person on a list. Emails, so the dialog can put the ones still to do back in the box. */
export type ListInviteState = ActionState & { invited?: string[]; added?: string[]; failed?: { email: string; message: string }[]; notSent?: string[] };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Invites everyone on a pasted list, with the same role, cohort and FTO. Stops sending when the email service's
 * hourly limit is reached, and says who's still to do.
 */
export async function inviteList(slug: string, input: z.input<typeof listSchema>): Promise<ListInviteState> {
  const { user, agency } = await requireMembership(slug, ["admin"]);
  const parsed = listSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the list and try again." };
  const { people, role, cohortId, ftoUserId } = parsed.data;

  const ctx = await inviteContext(agency.id, user.id);
  let limited = false;
  // A few at a time: quicker than one by one, and gentle on the email service.
  const results = await mapLimit(people, 3, async (p) => {
    if (limited) return { email: p.email, kind: "notSent" as const };
    const result = await inviteToAgency({ agencyId: agency.id, email: p.email, fullName: p.name, role, cohortId: role === "trainee" ? cohortId : null, badgeNumber: p.badge, invitedBy: user.id }, ctx);
    if (result.ok) return { email: p.email, kind: result.outcome, userId: result.userId };
    if (result.rateLimited) {
      limited = true;
      return { email: p.email, kind: "notSent" as const };
    }
    return { email: p.email, kind: "failed" as const, message: result.message };
  });

  const invited = results.filter((r) => r.kind === "invited").map((r) => r.email);
  const added = results.filter((r) => r.kind === "added").map((r) => r.email);
  const failed = results.flatMap((r) => (r.kind === "failed" ? [{ email: r.email, message: r.message }] : []));
  const notSent = results.filter((r) => r.kind === "notSent").map((r) => r.email);
  const joinedIds = results.flatMap((r) => ("userId" in r && r.userId ? [r.userId] : []));

  let paired = "";
  if (role === "trainee" && ftoUserId && joinedIds.length) {
    const pair = await addPairs(agency.id, user.id, ftoUserId, joinedIds);
    paired = pair.ok ? " They're paired with their FTO." : " Pairing them with the FTO didn't work: pair them from the list.";
  }
  if (joinedIds.length) revalidatePath(`/a/${slug}/admin/people`);

  const said = [
    invited.length ? `Invited ${plural(invited.length, "person", "people")}.` : "",
    added.length ? `Added ${plural(added.length, "person", "people")} who already had a login.` : "",
    failed.length ? `${plural(failed.length, "invitation")} didn't work.` : "",
    notSent.length ? `${plural(notSent.length, "invitation")} ${notSent.length === 1 ? "wasn't" : "weren't"} sent: the email service's hourly limit was reached. ${notSent.length === 1 ? "It's" : "They're"} still in the box; try again later.` : "",
  ].filter(Boolean);
  return {
    ok: failed.length === 0 && notSent.length === 0,
    message: said.join(" ") + paired,
    invited,
    added,
    failed,
    notSent,
  };
}

const updateSchema = z.object({
  membershipId: z.uuid(),
  role: roleSchema,
  cohortId: z.uuid().optional().or(z.literal("")),
  badgeNumber: z.string().trim().max(40).optional(),
});

export async function updateMember(
  slug: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { user, agency } = await requireMembership(slug, ["admin"]);
  const parsed = updateSchema.safeParse({
    membershipId: formData.get("membershipId"),
    role: formData.get("role"),
    cohortId: formData.get("cohortId") ?? "",
    badgeNumber: formData.get("badgeNumber") ?? "",
  });
  if (!parsed.success) return { ok: false, message: "Check the form and try again." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("memberships")
    .update({
      role: parsed.data.role,
      cohort_id: parsed.data.role === "trainee" ? parsed.data.cohortId || null : null,
      badge_number: parsed.data.badgeNumber || null,
    })
    .eq("id", parsed.data.membershipId)
    .eq("agency_id", agency.id);
  if (error) {
    return {
      ok: false,
      message: error.message.includes("at least one enabled admin")
        ? "The agency needs at least one admin. Make someone else an admin first."
        : "Couldn't save the change.",
    };
  }
  await recordAudit({
    agencyId: agency.id,
    actorId: user.id,
    action: "member.updated",
    targetType: "membership",
    targetId: parsed.data.membershipId,
    details: { role: parsed.data.role },
  });
  revalidatePath(`/a/${slug}/admin/people`);
  return { ok: true, message: "Saved." };
}

export async function setMemberStatus(
  slug: string,
  membershipId: string,
  status: "active" | "disabled",
): Promise<ActionState> {
  const { user, agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { error } = await supabase
    .from("memberships")
    .update({ status })
    .eq("id", membershipId)
    .eq("agency_id", agency.id);
  if (error) {
    return {
      ok: false,
      message: error.message.includes("at least one enabled admin")
        ? "The agency needs at least one admin. Make someone else an admin first."
        : "Couldn't change their access.",
    };
  }
  await recordAudit({
    agencyId: agency.id,
    actorId: user.id,
    action: status === "disabled" ? "member.disabled" : "member.enabled",
    targetType: "membership",
    targetId: membershipId,
  });
  revalidatePath(`/a/${slug}/admin/people`);
  return { ok: true, message: status === "disabled" ? "Access removed." : "Access restored." };
}

// ---------------------------------------------------------------------------------------------
// Pairing and cohorts, for one person or many
// ---------------------------------------------------------------------------------------------
const ids = z.array(z.uuid()).min(1).max(500);

/** Adds pairings that aren't there yet. Both must be members of the agency, which the database checks too. */
async function addPairs(agencyId: string, actorId: string, ftoUserId: string, traineeUserIds: string[]): Promise<ActionState> {
  const supabase = await createClient();
  const { data: members } = await supabase.from("memberships").select("user_id, role").eq("agency_id", agencyId).in("user_id", [ftoUserId, ...traineeUserIds]);
  const roles = new Map((members ?? []).map((m) => [m.user_id as string, m.role as string]));
  if (roles.get(ftoUserId) !== "fto") return { ok: false, message: "Choose an FTO." };
  const trainees = traineeUserIds.filter((id) => roles.get(id) === "trainee");
  if (!trainees.length) return { ok: false, message: "Choose trainees to pair." };
  const { error } = await supabase
    .from("fto_trainees")
    .upsert(
      trainees.map((t) => ({ agency_id: agencyId, fto_user_id: ftoUserId, trainee_user_id: t, created_by: actorId })),
      { onConflict: "agency_id,fto_user_id,trainee_user_id", ignoreDuplicates: true },
    );
  if (error) return { ok: false, message: "Couldn't pair them." };
  await recordAudit({ agencyId, actorId, action: "pairing.added", details: { ftoUserId, traineeUserIds: trainees } });
  return { ok: true, message: trainees.length === 1 ? "Paired." : `Paired ${trainees.length} trainees.` };
}

/** Pairs one FTO with several trainees. */
export async function pairTrainees(slug: string, ftoUserId: string, traineeUserIds: string[]): Promise<ActionState> {
  const { user, agency } = await requireMembership(slug, ["admin"]);
  if (!z.uuid().safeParse(ftoUserId).success || !ids.safeParse(traineeUserIds).success) return { ok: false, message: "Choose an FTO and trainees." };
  const result = await addPairs(agency.id, user.id, ftoUserId, traineeUserIds);
  revalidatePath(`/a/${slug}`, "layout");
  return result;
}

/** Makes these the trainee's FTOs: adds the new ones and removes the rest. */
export async function setTraineeFtos(slug: string, traineeUserId: string, ftoUserIds: string[]): Promise<ActionState> {
  const { user, agency } = await requireMembership(slug, ["admin"]);
  if (!z.uuid().safeParse(traineeUserId).success || !z.array(z.uuid()).max(50).safeParse(ftoUserIds).success) return { ok: false, message: "Check the form and try again." };
  const supabase = await createClient();
  const { data: now } = await supabase.from("fto_trainees").select("fto_user_id").eq("agency_id", agency.id).eq("trainee_user_id", traineeUserId);
  const before = (now ?? []).map((r) => r.fto_user_id as string);
  const gone = before.filter((id) => !ftoUserIds.includes(id));
  for (const fto of ftoUserIds.filter((id) => !before.includes(id))) {
    const added = await addPairs(agency.id, user.id, fto, [traineeUserId]);
    if (!added.ok) return added;
  }
  if (gone.length) {
    const { error } = await supabase.from("fto_trainees").delete().eq("agency_id", agency.id).eq("trainee_user_id", traineeUserId).in("fto_user_id", gone);
    if (error) return { ok: false, message: "Couldn't remove an FTO." };
    await recordAudit({ agencyId: agency.id, actorId: user.id, action: "pairing.removed", details: { traineeUserId, ftoUserIds: gone } });
  }
  revalidatePath(`/a/${slug}`, "layout");
  return { ok: true, message: ftoUserIds.length ? "FTOs saved." : "No FTO now. Their tests come to admins." };
}

/** Puts trainees in a cohort, or in none. */
export async function setCohort(slug: string, membershipIds: string[], cohortId: string | null): Promise<ActionState> {
  const { user, agency } = await requireMembership(slug, ["admin"]);
  if (!ids.safeParse(membershipIds).success || (cohortId !== null && !z.uuid().safeParse(cohortId).success)) return { ok: false, message: "Check the form and try again." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("memberships").update({ cohort_id: cohortId }).eq("agency_id", agency.id).eq("role", "trainee").in("id", membershipIds).select("id");
  if (error) return { ok: false, message: "Couldn't change the cohort." };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "member.cohort", details: { membershipIds, cohortId } });
  revalidatePath(`/a/${slug}/admin/people`);
  const n = data?.length ?? 0;
  return { ok: true, message: cohortId ? `Moved ${n === 1 ? "1 trainee" : `${n} trainees`}.` : `Took ${n === 1 ? "1 trainee" : `${n} trainees`} out of their cohort.` };
}

export async function resendMemberInvite(slug: string, membershipId: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { data: membership } = await supabase
    .from("memberships")
    .select("user_id, status")
    .eq("id", membershipId)
    .eq("agency_id", agency.id)
    .maybeSingle();
  if (!membership) return { ok: false, message: "Member not found." };
  if (membership.status !== "invited") {
    return { ok: false, message: "They've already joined." };
  }
  const result = await resendInvite(membership.user_id, await inviteContext(agency.id, user.id));
  return { ok: result.ok, message: result.message };
}

/** Sends a new invitation to everyone who hasn't accepted theirs, stopping if the email service's hourly limit is reached. */
export async function resendAllInvites(slug: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { data } = await supabase.from("memberships").select("user_id").eq("agency_id", agency.id).eq("status", "invited").limit(MAX_LISTED);
  const waiting = (data ?? []).map((m) => m.user_id as string);
  if (!waiting.length) return { ok: true, message: "Everyone has accepted their invitation." };

  const ctx = await inviteContext(agency.id, user.id);
  let limited = false;
  const results = await mapLimit(waiting, 3, async (id) => {
    if (limited) return "notSent" as const;
    const result = await resendInvite(id, ctx);
    if (result.rateLimited) limited = true;
    return result.ok ? ("sent" as const) : result.rateLimited ? ("notSent" as const) : ("failed" as const);
  });
  const sent = results.filter((r) => r === "sent").length;
  const notSent = results.filter((r) => r === "notSent").length;
  const failed = results.filter((r) => r === "failed").length;
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "member.invites_resent", details: { sent, notSent, failed } });
  return {
    ok: notSent === 0 && failed === 0,
    message: [
      sent ? `Sent ${plural(sent, "invitation")} again. The new links last 24 hours.` : "",
      failed ? `${plural(failed, "invitation")} didn't work: send those one at a time from the list to see why.` : "",
      notSent ? `${plural(notSent, "invitation")} ${notSent === 1 ? "wasn't" : "weren't"} sent: the email service's hourly limit was reached. Try again later.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  };
}
