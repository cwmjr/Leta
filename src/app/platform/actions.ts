"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { inviteToAgency } from "@/lib/invites";
import { recordAudit } from "@/lib/audit";
import type { ActionState } from "@/lib/types";

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/, "Use 1–48 lowercase letters, numbers and dashes.");

const stateSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, "Use the two-letter state code.")
  .optional()
  .or(z.literal(""));

function errors(error: z.ZodError) {
  const out: Record<string, string> = {};
  for (const issue of error.issues) out[String(issue.path[0])] ??= issue.message;
  return out;
}

const createSchema = z
  .object({
    name: z.string().trim().min(2, "Enter the agency name.").max(120),
    slug: slugSchema,
    state: stateSchema,
    jurisdiction: z.string().trim().max(160).optional(),
    isDemo: z.boolean(),
    adminName: z.string().trim().max(120).optional(),
    adminEmail: z.email("Enter a valid email.").optional().or(z.literal("")),
  })
  .refine((v) => v.isDemo || (v.adminEmail && v.adminName && v.adminName.length >= 2), {
    path: ["adminEmail"],
    message: "Every customer agency needs its first admin.",
  });

export async function createAgency(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePlatformAdmin();
  const parsed = createSchema.safeParse({
    name: formData.get("name"),
    slug: formData.get("slug"),
    state: formData.get("state") ?? "",
    jurisdiction: formData.get("jurisdiction") ?? "",
    isDemo: formData.get("isDemo") === "on",
    adminName: formData.get("adminName") ?? "",
    adminEmail: String(formData.get("adminEmail") ?? "").trim(),
  });
  if (!parsed.success) return { ok: false, fieldErrors: errors(parsed.error) };
  const input = parsed.data;

  const supabase = await createClient();
  const { data: agency, error } = await supabase
    .from("agencies")
    .insert({
      name: input.name,
      slug: input.slug,
      state: input.state || null,
      jurisdiction: input.jurisdiction || null,
      is_demo: input.isDemo,
      created_by: user.id,
    })
    .select("id, slug")
    .single();
  if (error || !agency) {
    if (error?.code === "23505") {
      return error.message.includes("single_demo")
        ? { ok: false, message: "A demo agency already exists. There can only be one." }
        : { ok: false, fieldErrors: { slug: "That address is taken." } };
    }
    return { ok: false, message: "Couldn't create the agency." };
  }

  await recordAudit({
    agencyId: agency.id,
    actorId: user.id,
    action: "agency.created",
    details: { name: input.name, is_demo: input.isDemo },
  });

  // The demo agency is run by the platform admin, so add them as its admin.
  if (input.isDemo) {
    await inviteToAgency({
      agencyId: agency.id,
      email: user.email,
      fullName: user.fullName || user.email,
      role: "admin",
      invitedBy: user.id,
    });
  }
  if (input.adminEmail) {
    const result = await inviteToAgency({
      agencyId: agency.id,
      email: input.adminEmail,
      fullName: input.adminName ?? "",
      role: "admin",
      invitedBy: user.id,
    });
    if (!result.ok) {
      revalidatePath("/platform");
      redirect(`/platform/agencies/${agency.id}?invite_error=1`);
    }
  }

  revalidatePath("/platform");
  redirect(`/platform/agencies/${agency.id}`);
}

const updateSchema = z.object({
  agencyId: z.uuid(),
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  state: stateSchema,
  status: z.enum(["active", "suspended"]),
  budget: z.coerce.number().min(0, "Budget can't be negative.").max(100000),
});

export async function updateAgency(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePlatformAdmin();
  const parsed = updateSchema.safeParse({
    agencyId: formData.get("agencyId"),
    name: formData.get("name"),
    slug: formData.get("slug"),
    state: formData.get("state") ?? "",
    status: formData.get("status"),
    budget: formData.get("budget"),
  });
  if (!parsed.success) return { ok: false, fieldErrors: errors(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase
    .from("agencies")
    .update({
      name: parsed.data.name,
      slug: parsed.data.slug,
      state: parsed.data.state || null,
      status: parsed.data.status,
      ai_monthly_budget_usd: parsed.data.budget,
    })
    .eq("id", parsed.data.agencyId);
  if (error) {
    return error.code === "23505"
      ? { ok: false, fieldErrors: { slug: "That address is taken." } }
      : { ok: false, message: "Couldn't save the agency." };
  }
  await recordAudit({
    agencyId: parsed.data.agencyId,
    actorId: user.id,
    action: "agency.updated",
    details: { status: parsed.data.status, budget: parsed.data.budget },
  });
  revalidatePath("/platform");
  revalidatePath(`/platform/agencies/${parsed.data.agencyId}`);
  return { ok: true, message: "Agency saved." };
}

const adminSchema = z.object({
  agencyId: z.uuid(),
  fullName: z.string().trim().min(2, "Enter their full name.").max(120),
  email: z.email("Enter a valid email."),
});

export async function inviteAgencyAdmin(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requirePlatformAdmin();
  const parsed = adminSchema.safeParse({
    agencyId: formData.get("agencyId"),
    fullName: formData.get("fullName"),
    email: String(formData.get("email") ?? "").trim(),
  });
  if (!parsed.success) return { ok: false, fieldErrors: errors(parsed.error) };

  const result = await inviteToAgency({
    agencyId: parsed.data.agencyId,
    email: parsed.data.email,
    fullName: parsed.data.fullName,
    role: "admin",
    invitedBy: user.id,
  });
  if (!result.ok) return { ok: false, message: result.message };
  revalidatePath(`/platform/agencies/${parsed.data.agencyId}`);
  return {
    ok: true,
    message: result.outcome === "added"
      ? `${parsed.data.fullName} was added as an admin.`
      : `Invitation sent to ${parsed.data.email}. The link lasts 24 hours.`,
  };
}
