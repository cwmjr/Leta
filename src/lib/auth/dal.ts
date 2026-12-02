import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Agency, Membership } from "@/lib/types";

export type SessionUser = { id: string; email: string; fullName: string };

/** The signed-in user (verified JWT claims + profile), or null. Memoized per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("email, full_name")
    .eq("id", claims.sub)
    .maybeSingle();

  return {
    id: claims.sub,
    email: profile?.email ?? (typeof claims.email === "string" ? claims.email : ""),
    fullName: profile?.full_name ?? "",
  };
});

export async function requireUser(next?: string): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  return user;
}

export const isPlatformAdmin = cache(async (): Promise<boolean> => {
  const user = await getSessionUser();
  if (!user) return false;
  const supabase = await createClient();
  const { data } = await supabase
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();
  return Boolean(data);
});

export async function requirePlatformAdmin(): Promise<SessionUser> {
  const user = await requireUser("/platform");
  if (!(await isPlatformAdmin())) notFound();
  return user;
}

export type MyMembership = Pick<Membership, "id" | "role" | "status"> & {
  agency: Pick<Agency, "id" | "name" | "slug" | "status" | "is_demo" | "primary_color" | "state">;
};

/** Agencies the signed-in user belongs to (not disabled). */
export const getMyMemberships = cache(async (): Promise<MyMembership[]> => {
  const user = await getSessionUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("memberships")
    .select("id, role, status, agency:agencies!inner(id, name, slug, status, is_demo, primary_color, state)")
    .eq("user_id", user.id)
    .neq("status", "disabled")
    .order("created_at");
  return (data ?? []) as unknown as MyMembership[];
});

export { safeNext } from "@/lib/url";
