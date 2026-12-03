"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { recordAudit } from "@/lib/audit";
import type { ActionState } from "@/lib/types";

const pairSchema = z.object({ ftoUserId: z.uuid(), traineeUserId: z.uuid() });

export async function addPairing(slug: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user, agency } = await requireMembership(slug, ["admin"]);
  const parsed = pairSchema.safeParse({
    ftoUserId: formData.get("ftoUserId"),
    traineeUserId: formData.get("traineeUserId"),
  });
  if (!parsed.success) return { ok: false, message: "Choose an FTO and a trainee." };

  const supabase = await createClient();
  const { error } = await supabase.from("fto_trainees").insert({
    agency_id: agency.id,
    fto_user_id: parsed.data.ftoUserId,
    trainee_user_id: parsed.data.traineeUserId,
    created_by: user.id,
  });
  if (error) {
    return {
      ok: false,
      message: error.code === "23505" ? "They're already paired." : "Couldn't create that pairing.",
    };
  }
  await recordAudit({
    agencyId: agency.id,
    actorId: user.id,
    action: "pairing.added",
    details: parsed.data,
  });
  revalidatePath(`/a/${slug}/admin/pairings`);
  return { ok: true, message: "Paired." };
}

export async function removePairing(
  slug: string,
  ftoUserId: string,
  traineeUserId: string,
): Promise<ActionState> {
  const { user, agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { error } = await supabase
    .from("fto_trainees")
    .delete()
    .eq("agency_id", agency.id)
    .eq("fto_user_id", ftoUserId)
    .eq("trainee_user_id", traineeUserId);
  if (error) return { ok: false, message: "Couldn't remove that pairing." };
  await recordAudit({
    agencyId: agency.id,
    actorId: user.id,
    action: "pairing.removed",
    details: { ftoUserId, traineeUserId },
  });
  revalidatePath(`/a/${slug}/admin/pairings`);
  return { ok: true, message: "Pairing removed." };
}
