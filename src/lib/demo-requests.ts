import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { z } from "zod";
import { supabaseSecretKey, siteUrl } from "@/lib/env";
import { demoRequestEmail } from "@/lib/notices/compose";
import { sendEmail } from "@/lib/notices/mail";
import { networkOf } from "@/lib/share/network";
import { createAdminClient } from "@/lib/supabase/admin";
import { OFFICER_RANGES, type DemoRequest } from "./demo-request-types";

// Requests for a demo from the public site. Anyone can send one, so each is checked here and limited by network,
// then written with the server's key, and platform admins are emailed.

/** How many requests one network can send in a day. A real agency sends one. */
const PER_NETWORK_PER_DAY = 5;

export const demoRequestSchema = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(120),
  email: z.email("Enter a valid email address.").trim().toLowerCase().max(254),
  phone: z.string().trim().max(40).optional().transform((v) => v || null),
  agency: z.string().trim().min(2, "Enter your agency's name.").max(160),
  title: z.string().trim().max(120).optional().transform((v) => v || null),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z]{2})?$/, "Use the two-letter state code.")
    .optional()
    .transform((v) => v || null),
  officers: z.enum(Object.keys(OFFICER_RANGES) as [keyof typeof OFFICER_RANGES, ...(keyof typeof OFFICER_RANGES)[]]).optional().or(z.literal("")).transform((v) => v || null),
  message: z.string().trim().max(4000, "Keep it under 4,000 characters.").optional().transform((v) => v || null),
});
export type DemoRequestInput = z.output<typeof demoRequestSchema>;

/** A hash of the visitor's network that changes every day: enough to limit, nothing to identify anyone. */
async function networkHash(): Promise<string> {
  const from = await headers();
  const address = from.get("x-real-ip") ?? from.get("x-forwarded-for")?.split(",")[0] ?? "";
  const key = createHmac("sha256", supabaseSecretKey()).update("leta demo requests").digest();
  return createHmac("sha256", key).update(`${new Date().toISOString().slice(0, 10)} ${networkOf(address)}`).digest("hex").slice(0, 32);
}

/**
 * Keeps a request and tells the platform admins, unless it looks like a bot: then it's kept quietly, so a real
 * request taken for a bot isn't lost. "limit" when this network has sent too many today.
 */
export async function saveDemoRequest(input: DemoRequestInput, from: { source: DemoRequest["source"]; sourceTitle: string | null; likelyBot: boolean }): Promise<"saved" | "limit"> {
  const db = createAdminClient();
  const hash = await networkHash();
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db.from("demo_requests").select("id", { count: "exact", head: true }).eq("network_hash", hash).gte("created_at", since);
  if ((count ?? 0) >= PER_NETWORK_PER_DAY) return "limit";

  const { data, error } = await db
    .from("demo_requests")
    .insert({ ...input, source: from.source, source_title: from.sourceTitle?.slice(0, 200) ?? null, likely_bot: from.likelyBot, network_hash: hash })
    .select("*")
    .single();
  if (error || !data) throw new Error(`Couldn't save a demo request: ${error?.message ?? "no row"}`);
  if (!from.likelyBot) await tellPlatformAdmins(data as DemoRequest);
  return "saved";
}

async function tellPlatformAdmins(request: DemoRequest) {
  const db = createAdminClient();
  const { data } = await db.from("platform_admins").select("profile:profiles(email, full_name)");
  const admins = ((data ?? []) as unknown as { profile: { email: string; full_name: string } | null }[]).flatMap((r) => (r.profile?.email ? [r.profile] : []));
  const site = siteUrl();
  await Promise.all(admins.map((a) => sendEmail(a.email, demoRequestEmail({ to: a.full_name || a.email, request, site }), `${site}/account/notifications`)));
}
