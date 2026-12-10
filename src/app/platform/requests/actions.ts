"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";

/** Marks how a request for a demo is going. Row-level security lets only platform admins. */
export async function setDemoRequestStatus(id: string, status: "new" | "contacted" | "closed"): Promise<ActionState> {
  const user = await requirePlatformAdmin();
  const parsed = z.object({ id: z.uuid(), status: z.enum(["new", "contacted", "closed"]) }).safeParse({ id, status });
  if (!parsed.success) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const handled = parsed.data.status === "new" ? { handled_by: null, handled_at: null } : { handled_by: user.id, handled_at: new Date().toISOString() };
  const { data, error } = await supabase.from("demo_requests").update({ status: parsed.data.status, ...handled }).eq("id", parsed.data.id).select("id");
  if (error || !data?.length) return { ok: false, message: "Couldn't save that. Reload the page and try again." };
  revalidatePath("/platform/requests");
  revalidatePath("/platform");
  return { ok: true, message: "Saved." };
}
