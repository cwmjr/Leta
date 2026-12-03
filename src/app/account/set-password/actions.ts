"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/dal";
import type { ActionState } from "@/lib/types";

const schema = z
  .object({
    fullName: z.string().trim().min(2, "Enter your full name.").max(120),
    password: z
      .string()
      .min(10, "Use at least 10 characters.")
      .regex(/[A-Za-z]/, "Include at least one letter.")
      .regex(/[0-9]/, "Include at least one number."),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords don't match." });

export async function setPassword(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser("/account/set-password");
  const parsed = schema.safeParse({
    fullName: formData.get("fullName"),
    password: formData.get("password"),
    confirm: formData.get("confirm"),
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { ok: false, fieldErrors };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
    data: { full_name: parsed.data.fullName },
  });
  if (error) {
    return {
      ok: false,
      message:
        error.code === "same_password"
          ? "Choose a password you haven't used before."
          : "We couldn't save that password. Try a stronger one.",
    };
  }
  await supabase.from("profiles").update({ full_name: parsed.data.fullName }).eq("id", user.id);
  await supabase.rpc("activate_my_memberships");
  redirect("/select-agency");
}
