"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { isUuid } from "@/lib/learn/store";
import { createClient } from "@/lib/supabase/server";
import { SUPPORT_HOURS } from "@/lib/support/types";
import { requireMembership } from "@/lib/tenant/guards";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage, invalid } from "@/lib/validation";

const schema = z.object({
  contact: z.uuid("Choose who to let in."),
  hours: z.enum(Object.keys(SUPPORT_HOURS) as [keyof typeof SUPPORT_HOURS], "Choose for how long."),
  reason: z.string().trim().min(5, "Say what they should look at.").max(500),
});

export async function grantSupportAccess(slug: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const parsed = schema.safeParse({ contact: formData.get("contact"), hours: formData.get("hours"), reason: formData.get("reason") });
  if (!parsed.success) return invalid(parsed.error);
  const { contact, hours, reason } = parsed.data;
  const supabase = await createClient();
  // A minute less, because the database counts the week from its own clock.
  const expires = new Date(Date.now() + Number(hours) * 3_600_000 - 60_000).toISOString();
  const { error } = await supabase.from("support_access_grants").insert({ agency_id: agency.id, platform_admin_id: contact, granted_by: user.id, reason, expires_at: expires });
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't let them in. Try again.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "support.granted", targetType: "support", targetId: contact, details: { hours: Number(hours), reason } });
  revalidatePath(`/a/${slug}`, "layout");
  return { ok: true, message: `They can look for ${SUPPORT_HOURS[hours]}. You can end it any time.` };
}

export async function endSupportAccess(slug: string, id: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  if (!isUuid(id)) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("support_access_grants").update({ revoked_at: new Date().toISOString() }).eq("id", id).eq("agency_id", agency.id).select("id");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't end it. Reload the page.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "support.ended", targetType: "support", targetId: id });
  revalidatePath(`/a/${slug}`, "layout");
  return { ok: true, message: "Ended. They can't look any more." };
}
