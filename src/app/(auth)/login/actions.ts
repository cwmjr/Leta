"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/auth/dal";
import { siteUrl } from "@/lib/env";
import type { ActionState } from "@/lib/types";

const emailSchema = z
  .email({ message: "Enter a valid email address." })
  .transform((e) => e.trim().toLowerCase());

export async function signInWithPassword(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const email = emailSchema.safeParse(String(formData.get("email") ?? "").trim());
  const password = String(formData.get("password") ?? "");
  if (!email.success) return { ok: false, fieldErrors: { email: email.error.issues[0].message } };
  if (!password) return { ok: false, fieldErrors: { password: "Enter your password." } };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: email.data, password });
  if (error) {
    // One message whatever went wrong, so the form doesn't reveal which emails have accounts.
    return { ok: false, message: "That email and password don't match an account." };
  }
  await supabase.rpc("activate_my_memberships");
  redirect(safeNext(formData.get("next")));
}

export async function sendSignInLink(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const email = emailSchema.safeParse(String(formData.get("email") ?? "").trim());
  if (!email.success) return { ok: false, fieldErrors: { email: email.error.issues[0].message } };

  const supabase = await createClient();
  const next = safeNext(formData.get("next"));
  const { error } = await supabase.auth.signInWithOtp({
    email: email.data,
    options: {
      shouldCreateUser: false,
      emailRedirectTo: `${siteUrl()}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });
  if (error?.status === 429) {
    return { ok: false, message: "Too many requests. Wait a minute and try again." };
  }
  return {
    ok: true,
    message: "If that email has an account, a sign-in link is on its way. It expires in one hour.",
  };
}

export async function sendPasswordReset(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const email = emailSchema.safeParse(String(formData.get("email") ?? "").trim());
  if (!email.success) return { ok: false, fieldErrors: { email: email.error.issues[0].message } };

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email.data, {
    redirectTo: `${siteUrl()}/auth/callback?next=/account/set-password`,
  });
  if (error?.status === 429) {
    return { ok: false, message: "Too many requests. Wait a minute and try again." };
  }
  return { ok: true, message: "If that email has an account, a reset link is on its way." };
}
