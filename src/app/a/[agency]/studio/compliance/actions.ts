"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { CheckError, runCheck, type CheckTarget } from "@/lib/compliance/check";
import { getContentCheck } from "@/lib/compliance/store";
import type { CheckReason, CheckState, FindingStatus } from "@/lib/compliance/types";
import { isUuid } from "@/lib/learn/store";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import type { ActionState, MemberRole } from "@/lib/types";
import { dbErrorMessage } from "@/lib/validation";

const STAFF: MemberRole[] = ["admin", "fto"];
const RELOAD: ActionState = { ok: false, message: "Reload the page and try again." };

export type CheckResult = ActionState & { state?: CheckState };

const target = z.object({ kind: z.enum(["lesson", "scenario"]), versionId: z.uuid() });
const reason = z.enum(["written", "publish", "asked"]);

/** Checks a version against the agency's law, cases and policy. Takes one to two minutes. */
export async function checkContent(slug: string, input: CheckTarget, why: Exclude<CheckReason, "source_changed">): Promise<CheckResult> {
  const { agency, user } = await requireMembership(slug, STAFF);
  const parsed = target.safeParse(input);
  const asked = reason.safeParse(why);
  if (!parsed.success || !asked.success) return RELOAD;
  try {
    await runCheck({ supabase: await createClient(), agency, userId: user.id }, parsed.data, asked.data);
  } catch (error) {
    if (!(error instanceof CheckError)) console.error("A compliance check failed", error);
    return { ok: false, message: error instanceof CheckError ? error.message : "The check didn't work this time. Try again." };
  }
  return { ok: true, message: "Checked.", state: await getContentCheck(agency.id, parsed.data) };
}

/** Checks whatever a lesson or scenario has: its draft if there is one, otherwise what's published. */
export async function checkLatest(slug: string, kind: CheckTarget["kind"], contentId: string, why: Exclude<CheckReason, "source_changed">): Promise<CheckResult> {
  const { agency } = await requireMembership(slug, STAFF);
  if (!isUuid(contentId)) return RELOAD;
  const supabase = await createClient();
  const { data } = await (kind === "lesson"
    ? supabase.from("lesson_versions").select("id, status").eq("agency_id", agency.id).eq("lesson_id", contentId).neq("status", "retired")
    : supabase.from("scenario_versions").select("id, status").eq("agency_id", agency.id).eq("scenario_id", contentId).neq("status", "retired"));
  const version = (data ?? []).find((v) => v.status === "draft") ?? data?.[0];
  return version ? checkContent(slug, { kind, versionId: version.id }, why) : RELOAD;
}

/** Settles a finding, sets it aside for a legal advisor, or opens it again. The reason stays with it. */
export async function decideFinding(slug: string, findingId: string, status: FindingStatus, note: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, STAFF);
  const parsed = z.object({ id: z.uuid(), status: z.enum(["open", "dismissed", "legal_review"]), note: z.string().trim().max(2_000, "Keep the reason under 2,000 characters.") }).safeParse({ id: findingId, status, note });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? RELOAD.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("resolve_finding", { p_finding_id: parsed.data.id, p_status: parsed.data.status, p_note: parsed.data.note });
  if (error) return { ok: false, message: dbErrorMessage(error, "That couldn't be saved. Try again.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: `finding.${status === "open" ? "reopened" : status}`, targetType: "finding", targetId: parsed.data.id, details: { note: parsed.data.note } });
  return { ok: true };
}

/** Shows what changed in the lists after several checks. */
export async function refreshCompliance(slug: string): Promise<void> {
  await requireMembership(slug, STAFF);
  revalidatePath(`/a/${slug}/studio`, "layout");
}
