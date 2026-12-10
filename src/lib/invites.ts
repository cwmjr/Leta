import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/env";
import { recordAudit } from "@/lib/audit";
import { addedEmail } from "@/lib/notices/compose";
import { sendEmail } from "@/lib/notices/mail";
import type { MemberRole } from "@/lib/types";

export type InviteInput = {
  agencyId: string;
  email: string;
  fullName: string;
  role: MemberRole;
  cohortId?: string | null;
  badgeNumber?: string | null;
  invitedBy: string;
};

/**
 * What the invitation says about where it's from. The email names the agency and the person who sent it, so it
 * doesn't read like phishing. The invite template reads these as `{{ .Data.agency_name }}` and
 * `{{ .Data.invited_by_name }}` (supabase/templates/invite.html).
 */
export type InviteContext = { agencyName: string; agencySlug: string; agencyState: string | null; inviterName: string | null };

/** "invited": they get an email to set a password. "added": they already sign in, and can open the agency now. */
export type InviteResult =
  | { ok: true; outcome: "invited" | "added"; userId: string }
  | { ok: false; message: string; rateLimited?: boolean };

const RATE_LIMITED = "The email service's hourly limit was reached. Try again later.";

/** Supabase answers 429 when its hourly email limit is used up (Authentication → Rate Limits). */
const isRateLimited = (error: { status?: number; code?: string } | null) => error?.status === 429 || error?.code === "over_email_send_rate_limit";

/** Looks up the agency and the inviter once, for one invitation or a whole list. */
export async function inviteContext(agencyId: string, invitedBy: string): Promise<InviteContext> {
  const admin = createAdminClient();
  const [{ data: agency }, { data: inviter }] = await Promise.all([
    admin.from("agencies").select("name, slug, state").eq("id", agencyId).maybeSingle(),
    admin.from("profiles").select("full_name").eq("id", invitedBy).maybeSingle(),
  ]);
  return {
    agencyName: (agency?.name as string | undefined) ?? "your agency",
    agencySlug: (agency?.slug as string | undefined) ?? "",
    agencyState: (agency?.state as string | null | undefined) ?? null,
    inviterName: (inviter?.full_name as string | undefined)?.trim() || null,
  };
}

type PriorMembership = { id: string; status: string };

const emailData = (ctx: InviteContext) => ({ agency_name: ctx.agencyName, invited_by_name: ctx.inviterName ?? "" });

/**
 * Adds someone to an agency.
 *
 * - New people get Supabase's invitation email, to set a password.
 * - People invited before who never accepted get a new invitation, naming this agency: the link they had may
 *   have expired. Accepting it opens every agency they've been invited to.
 * - People who already sign in are added straight away, and get an email saying so.
 *
 * The caller must already have checked that the acting user may invite into this agency. The membership row
 * itself is written with the acting user's own client, so row-level security checks the permission again.
 */
export async function inviteToAgency(input: InviteInput, known?: InviteContext): Promise<InviteResult> {
  const email = input.email.trim().toLowerCase();
  const admin = createAdminClient();
  const supabase = await createClient();
  const ctx = known ?? (await inviteContext(input.agencyId, input.invitedBy));

  const { data: existing } = await admin.from("profiles").select("id, full_name").eq("email", email).maybeSingle();
  let userId = existing?.id as string | undefined;
  let joined = false;
  let prior: PriorMembership | null = null;
  if (userId) {
    const [{ data: auth }, { data: membership }] = await Promise.all([
      admin.auth.admin.getUserById(userId),
      supabase.from("memberships").select("id, status").eq("agency_id", input.agencyId).eq("user_id", userId).maybeSingle(),
    ]);
    // Accepting an invitation confirms the email, so a confirmed email means they've signed in before.
    joined = Boolean(auth.user?.email_confirmed_at);
    prior = membership as PriorMembership | null;
    // Checked before anything is sent, so nobody is emailed about an agency they're already in.
    if (prior && prior.status !== "disabled") return { ok: false, message: "That person is already a member of this agency." };
  }

  if (!joined) {
    // The template reads the agency from the user's metadata, which a repeat invitation doesn't change by itself.
    if (userId) await admin.auth.admin.updateUserById(userId, { user_metadata: emailData(ctx) });
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { full_name: input.fullName.trim(), ...emailData(ctx) },
      redirectTo: `${siteUrl()}/account/set-password`,
    });
    if (error || !data.user) {
      return isRateLimited(error)
        ? { ok: false, message: RATE_LIMITED, rateLimited: true }
        : { ok: false, message: `Couldn't send the invitation${error?.message ? `: ${error.message}` : "."}` };
    }
    userId = data.user.id;
  }
  if (!userId) return { ok: false, message: "Couldn't send the invitation." };

  const row = {
    agency_id: input.agencyId,
    user_id: userId,
    role: input.role,
    status: joined ? "active" : "invited",
    cohort_id: input.role === "trainee" ? (input.cohortId ?? null) : null,
    badge_number: input.badgeNumber?.trim() || null,
    invited_by: input.invitedBy,
    invited_at: new Date().toISOString(),
  };
  const { error } = prior
    ? await supabase.from("memberships").update(row).eq("id", prior.id)
    : await supabase.from("memberships").insert(row);
  if (error) {
    return { ok: false, message: "You don't have permission to add people to this agency." };
  }

  await recordAudit({
    agencyId: input.agencyId,
    actorId: input.invitedBy,
    action: "member.invited",
    targetType: "user",
    targetId: userId,
    details: { role: input.role, existingUser: joined },
  });

  // Someone adding themselves (a platform admin running the demo agency) doesn't need telling.
  if (joined && userId !== input.invitedBy && ctx.agencySlug) {
    const to = (existing?.full_name as string | undefined) || email;
    await sendEmail(email, addedEmail({ to, agency: { name: ctx.agencyName, slug: ctx.agencySlug, state: ctx.agencyState }, role: input.role, invitedBy: ctx.inviterName, site: siteUrl() }), `${siteUrl()}/account/notifications`);
  }
  return { ok: true, outcome: joined ? "added" : "invited", userId };
}

/** Sends the invitation again to someone who hasn't accepted yet, with a new link that lasts as long as the first. */
export async function resendInvite(userId: string, ctx: InviteContext): Promise<{ ok: boolean; message: string; rateLimited?: boolean }> {
  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("email, full_name")
    .eq("id", userId)
    .maybeSingle();
  if (!profile) return { ok: false, message: "That person no longer exists." };

  await admin.auth.admin.updateUserById(userId, { user_metadata: emailData(ctx) });
  const { error } = await admin.auth.admin.inviteUserByEmail(profile.email, {
    data: { full_name: profile.full_name, ...emailData(ctx) },
    redirectTo: `${siteUrl()}/account/set-password`,
  });
  if (error) {
    if (isRateLimited(error)) return { ok: false, message: RATE_LIMITED, rateLimited: true };
    return error.code === "email_exists" || error.status === 422
      ? { ok: false, message: "They've already accepted, so they can sign in or reset their password." }
      : { ok: false, message: `Couldn't send the invitation${error.message ? `: ${error.message}` : "."}` };
  }
  return { ok: true, message: `Invitation sent again to ${profile.email}.` };
}
