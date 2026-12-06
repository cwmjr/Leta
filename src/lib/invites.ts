import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/env";
import { recordAudit } from "@/lib/audit";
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

export type InviteResult = { ok: true; existingUser: boolean; userId: string } | { ok: false; message: string };

/**
 * Adds someone to an agency. New people get a Supabase invite email to set a password; people
 * who already have an Elassan login (for example, from another agency) are added straight away.
 *
 * The caller must already have checked that the acting user may invite into this agency. The
 * membership row itself is written with the acting user's own client, so row-level security
 * checks the permission a second time.
 */
export async function inviteToAgency(input: InviteInput): Promise<InviteResult> {
  const email = input.email.trim().toLowerCase();
  const admin = createAdminClient();

  const { data: existing } = await admin
    .from("profiles")
    .select("id")
    .eq("email", email)
    .maybeSingle();

  let userId = existing?.id as string | undefined;
  if (!userId) {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { full_name: input.fullName.trim() },
      redirectTo: `${siteUrl()}/account/set-password`,
    });
    if (error || !data.user) {
      return {
        ok: false,
        message:
          error?.status === 429
            ? "The email service is rate-limited. Wait a few minutes and try again."
            : `Couldn't send the invitation${error?.message ? `: ${error.message}` : "."}`,
      };
    }
    userId = data.user.id;
  }

  const supabase = await createClient();
  const { data: prior } = await supabase
    .from("memberships")
    .select("id, status")
    .eq("agency_id", input.agencyId)
    .eq("user_id", userId)
    .maybeSingle();
  if (prior && prior.status !== "disabled") {
    return { ok: false, message: "That person is already a member of this agency." };
  }

  const row = {
    agency_id: input.agencyId,
    user_id: userId,
    role: input.role,
    status: existing ? "active" : "invited",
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
    details: { role: input.role, existingUser: Boolean(existing) },
  });
  return { ok: true, existingUser: Boolean(existing), userId };
}

/** Re-sends the invitation email to someone who hasn't accepted yet. */
export async function resendInvite(userId: string): Promise<{ ok: boolean; message: string }> {
  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("email, full_name")
    .eq("id", userId)
    .maybeSingle();
  if (!profile) return { ok: false, message: "That person no longer exists." };

  const { error } = await admin.auth.admin.inviteUserByEmail(profile.email, {
    data: { full_name: profile.full_name },
    redirectTo: `${siteUrl()}/account/set-password`,
  });
  if (error) {
    return {
      ok: false,
      message:
        error.status === 429
          ? "The email service is rate-limited. Try again in a few minutes."
          : "They've already accepted, so they can sign in or reset their password.",
    };
  }
  return { ok: true, message: `Invitation re-sent to ${profile.email}.` };
}
