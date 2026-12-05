"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { recordAudit } from "@/lib/audit";
import type { ActionState } from "@/lib/types";

const schema = z.object({
  name: z.string().trim().min(2, "Enter the agency name.").max(120),
  jurisdiction: z.string().trim().max(160).optional(),
  primaryColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a hex color like #1e3a5f.")
    .optional()
    .or(z.literal("")),
  ftoBuilds: z.boolean(),
  ftoCanPublish: z.boolean(),
  tutorScope: z.enum(["training_set", "whole_library"]),
});

export async function updateAgencySettings(
  slug: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const { user, agency } = await requireMembership(slug, ["admin"]);
  const parsed = schema.safeParse({
    name: formData.get("name"),
    jurisdiction: formData.get("jurisdiction") ?? "",
    primaryColor: formData.get("primaryColor") ?? "",
    ftoBuilds: formData.get("ftoBuilds") === "on",
    ftoCanPublish: formData.get("ftoCanPublish") === "on",
    tutorScope: formData.get("tutorScope"),
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { ok: false, fieldErrors };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("agencies")
    .update({
      name: parsed.data.name,
      jurisdiction: parsed.data.jurisdiction || null,
      primary_color: parsed.data.primaryColor || null,
      settings: {
        ...agency.settings,
        // Publishing needs building; building alone means an admin publishes.
        fto_builds_training: parsed.data.ftoBuilds || parsed.data.ftoCanPublish,
        fto_can_publish: parsed.data.ftoBuilds && parsed.data.ftoCanPublish,
        tutor_scope: parsed.data.tutorScope,
      },
    })
    .eq("id", agency.id);
  if (error) return { ok: false, message: "Couldn't save the settings." };

  await recordAudit({
    agencyId: agency.id,
    actorId: user.id,
    action: "agency.settings_updated",
    details: { fto_builds_training: parsed.data.ftoBuilds, fto_can_publish: parsed.data.ftoBuilds && parsed.data.ftoCanPublish, tutor_scope: parsed.data.tutorScope },
  });
  revalidatePath(`/a/${slug}`, "layout");
  return { ok: true, message: "Settings saved." };
}
