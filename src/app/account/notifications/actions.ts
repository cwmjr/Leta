"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";

/** Saves which emails the signed-in person wants. Row-level security keeps it to their own row. */
export async function saveNoticeSettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser("/account/notifications");
  const supabase = await createClient();
  // Only the choices that were on the page change; the others keep what they were, for a role they may get later.
  const shown = String(formData.get("shown") ?? "").split(",");
  const { data: before } = await supabase.from("notice_settings").select("new_work, reviews, summary").eq("user_id", user.id).maybeSingle();
  const pick = (name: "new_work" | "reviews" | "summary") => (shown.includes(name) ? formData.get(name) === "on" : (before?.[name] ?? true));
  const choices = { new_work: pick("new_work"), reviews: pick("reviews"), summary: pick("summary"), updated_at: new Date().toISOString() };
  // Not an upsert: that would write user_id too, which nobody may change.
  const { error } = before
    ? await supabase.from("notice_settings").update(choices).eq("user_id", user.id)
    : await supabase.from("notice_settings").insert({ user_id: user.id, ...choices });
  if (error) {
    console.error("Couldn't save email choices", error.message);
    return { ok: false, message: "Couldn't save your choices. Try again." };
  }
  revalidatePath("/account/notifications");
  return { ok: true, message: "Saved." };
}
