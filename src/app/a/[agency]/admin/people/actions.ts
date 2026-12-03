"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { inviteToAgency, resendInvite } from "@/lib/invites";
import { recordAudit } from "@/lib/audit";
import type { ActionState } from "@/lib/types";

const roleSchema = z.enum(["admin", "fto", "trainee"]);

const inviteSchema = z.object({
  fullName: z.string().trim().min(2, "Enter their full name.").max(120),
  email: z.email("Enter a valid email address.").trim(),
  role: roleSchema,
  cohortId: z.uuid().optional().or(z.literal("")),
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

  revalidatePath(`/a/${slug}/admin/people`);
  return {
    ok: true,
    message: result.existingUser
      ? `${parsed.data.fullName} already has a LETA login, so they've been added and can sign in now.`
      : `Invitation sent to ${parsed.data.email}.`,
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

export async function resendMemberInvite(slug: string, membershipId: string): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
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
  const result = await resendInvite(membership.user_id);
  return { ok: result.ok, message: result.message };
}
