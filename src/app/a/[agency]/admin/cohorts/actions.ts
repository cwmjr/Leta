"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";

const schema = z
  .object({
    name: z.string().trim().min(1, "Name the cohort.").max(120),
    startsOn: z.iso.date().optional().or(z.literal("")),
    endsOn: z.iso.date().optional().or(z.literal("")),
  })
  .refine((v) => !v.startsOn || !v.endsOn || v.endsOn >= v.startsOn, {
    path: ["endsOn"],
    message: "The end date must be after the start date.",
  });

export async function createCohort(slug: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const parsed = schema.safeParse({
    name: formData.get("name"),
    startsOn: formData.get("startsOn") ?? "",
    endsOn: formData.get("endsOn") ?? "",
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { ok: false, fieldErrors };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("cohorts").insert({
    agency_id: agency.id,
    name: parsed.data.name,
    starts_on: parsed.data.startsOn || null,
    ends_on: parsed.data.endsOn || null,
  });
  if (error) {
    return {
      ok: false,
      message: error.code === "23505" ? "A cohort with that name already exists." : "Couldn't create the cohort.",
    };
  }
  revalidatePath(`/a/${slug}/admin/cohorts`);
  return { ok: true, message: `Cohort "${parsed.data.name}" created.` };
}

export async function deleteCohort(slug: string, cohortId: string): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { error } = await supabase.from("cohorts").delete().eq("id", cohortId).eq("agency_id", agency.id);
  if (error) return { ok: false, message: "Couldn't delete the cohort." };
  revalidatePath(`/a/${slug}/admin/cohorts`);
  return { ok: true, message: "Cohort deleted. Its trainees now have no cohort." };
}
