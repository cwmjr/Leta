"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { listShareLinks } from "@/lib/share/links";
import { endOfDay } from "@/lib/share/types";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage } from "@/lib/validation";

const refresh = () => {
  revalidatePath("/platform/share");
  revalidatePath("/a/[agency]/studio", "layout");
};

const linkInput = z.object({
  agencyId: z.uuid(),
  target: z.enum(["module", "lesson"]),
  targetId: z.uuid(),
  label: z.string().trim().max(120, "Keep the name under 120 characters."),
  /** A date box's value, or empty for no end. */
  expiresOn: z.string().max(10),
  practiceAi: z.boolean(),
  aiDailyLimit: z.number().int().min(1, "Allow at least one.").max(25, "Allow at most 25 a day."),
});
export type ShareLinkInput = z.input<typeof linkInput>;

/** Makes a public link to a published demo module or lesson. The database refuses any other agency's. */
export async function createShareLink(input: ShareLinkInput): Promise<ActionState> {
  const user = await requirePlatformAdmin();
  const parsed = linkInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the link's details." };
  const { agencyId, target, targetId, label, expiresOn, practiceAi, aiDailyLimit } = parsed.data;
  const expiresAt = endOfDay(expiresOn);
  if (expiresOn && (!expiresAt || new Date(expiresAt).getTime() < Date.now())) return { ok: false, message: "Choose an end date that hasn't passed." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("public_share_links")
    .insert({
      agency_id: agencyId,
      target,
      module_id: target === "module" ? targetId : null,
      lesson_id: target === "lesson" ? targetId : null,
      label,
      practice_ai_enabled: practiceAi,
      ai_daily_limit: aiDailyLimit,
      expires_at: expiresAt,
      created_by: user.id,
    })
    .select("id")
    .single();
  if (error || !data) return { ok: false, message: dbErrorMessage(error, "Couldn't make the link.") };
  await recordAudit({ agencyId, actorId: user.id, action: "share_link.created", targetType: target, targetId, details: { link_id: data.id, practice_ai: practiceAi, expires_at: expiresAt } });
  refresh();
  return { ok: true, message: "Link made. Anyone who has it can open it." };
}

/** Turns a link off for good. */
export async function revokeShareLink(id: string): Promise<ActionState> {
  const user = await requirePlatformAdmin();
  if (!z.uuid().safeParse(id).success) return { ok: false, message: "Reload the page and try again." };
  const link = (await listShareLinks()).find((l) => l.id === id);
  const supabase = await createClient();
  const { data, error } = await supabase.from("public_share_links").update({ revoked_at: new Date().toISOString() }).eq("id", id).is("revoked_at", null).select("id");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't turn the link off. Is it off already?") };
  await recordAudit({ agencyId: link?.agency_id ?? null, actorId: user.id, action: "share_link.revoked", targetType: link?.target, targetId: link?.module_id ?? link?.lesson_id ?? undefined, details: { link_id: id } });
  refresh();
  return { ok: true, message: "Link turned off. It doesn't open any more." };
}
