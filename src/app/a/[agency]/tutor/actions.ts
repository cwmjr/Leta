"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import type { ActionState } from "@/lib/types";

/** Deletes one of the member's own conversations (row-level security allows no others). */
export async function deleteThread(slug: string, threadId: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug);
  const supabase = await createClient();
  const { error } = await supabase.from("tutor_threads").delete().eq("id", threadId).eq("agency_id", agency.id).eq("user_id", user.id);
  if (error) return { ok: false, message: "Couldn't delete that conversation." };
  revalidatePath(`/a/${slug}/tutor`, "layout");
  return { ok: true };
}
