import "server-only";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { nowIso } from "@/lib/time";
import type { SupportContact, SupportData, SupportOverview, SupportSection } from "./types";

/** For an agency's admins: who can look at the agency right now. */
export async function liveSupportAccess(agencyId: string): Promise<{ id: string; expires_at: string }[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("support_access_grants").select("id, expires_at").eq("agency_id", agencyId).is("revoked_at", null).gt("expires_at", nowIso()).order("expires_at").limit(20);
  return data ?? [];
}

/** For an agency's admins: who was let in, and what they looked at. */
export async function getSupportOverview(agencyId: string): Promise<SupportOverview> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("support_access_overview", { p_agency_id: agencyId });
  if (error) throw new Error(`Couldn't load support access: ${error.message}`);
  return data as SupportOverview;
}

export async function listSupportContacts(): Promise<SupportContact[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("support_contacts");
  return (data ?? []) as SupportContact[];
}

export type MyGrant = { id: string; agency_id: string; reason: string; expires_at: string };
/** For a platform admin: the agencies they've been let into, and for how long. */
export async function listMyGrants(userId: string, agencyId?: string): Promise<MyGrant[]> {
  const supabase = await createClient();
  const query = supabase.from("support_access_grants").select("id, agency_id, reason, expires_at").eq("platform_admin_id", userId).is("revoked_at", null).gt("expires_at", nowIso());
  const { data } = await (agencyId ? query.eq("agency_id", agencyId) : query).order("expires_at", { ascending: false }).limit(100);
  return (data ?? []) as MyGrant[];
}

/** Looks at one part of an agency, as support. The database writes it down, and refuses without access. */
export async function readAsSupport<S extends SupportSection>(agencyId: string, section: S): Promise<SupportData[S]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("support_read", { p_agency_id: agencyId, p_section: section });
  if (error?.code === "42501") notFound();
  if (error) throw new Error(`Couldn't read ${section}: ${error.message}`);
  return data as SupportData[S];
}
