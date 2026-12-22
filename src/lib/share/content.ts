import "server-only";
import { createClient } from "@supabase/supabase-js";
import { io } from "next/cache";
import { cache } from "react";
import { supabasePublishableKey, supabaseUrl } from "@/lib/env";
import { isUuid } from "@/lib/learn/store";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Agency } from "@/lib/types";
import type { SharedContent } from "./types";

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/**
 * What a public link opens, or null if it doesn't open anything: no such link, turned off, expired, not
 * published, or a lesson it doesn't include. Asks the database as a signed-out visitor, whoever is asking,
 * so it can only ever return what get_shared_content gives everyone.
 */
export const getShared = cache(async (token: string, lessonId?: string): Promise<SharedContent | null> => {
  if (!TOKEN.test(token) || (lessonId !== undefined && !isUuid(lessonId))) return null;
  await io();
  const anyone = createClient(supabaseUrl(), supabasePublishableKey(), { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  const { data, error } = await anyone.rpc("get_shared_content", { p_token: token, p_lesson_id: lessonId ?? null });
  if (error) throw new Error(`Couldn't read the shared content: ${error.message}`);
  return data as SharedContent | null;
});

/**
 * The demo agency behind a link, for reading its library and checking exercises with the server's own
 * client. Only call it after getShared has returned something.
 */
export async function sharingAgency(token: string): Promise<Agency> {
  const { data, error } = await createAdminClient()
    .from("public_share_links")
    .select("agency:agencies!inner(id, name, slug, state, county, city, jurisdiction, logo_path, primary_color, settings, status, is_demo, ai_monthly_budget_usd, created_at)")
    .eq("token", token)
    .eq("agency.is_demo", true)
    .maybeSingle();
  if (error || !data) throw new Error(`Couldn't find the demo agency: ${error?.message ?? "no such link"}`);
  return data.agency as unknown as Agency;
}
