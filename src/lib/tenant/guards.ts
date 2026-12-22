import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUser, type SessionUser } from "@/lib/auth/dal";
import { mayPublish } from "@/lib/learn/store";
import { canBuildTraining } from "@/lib/types";
import type { Agency, MemberRole, Membership } from "@/lib/types";

export type AgencyContext = {
  user: SessionUser;
  agency: Agency;
  membership: Pick<Membership, "id" | "role" | "status" | "cohort_id">;
};

/**
 * Resolves the agency from its slug and the caller's membership in it. Anyone who is not a
 * member gets a 404, so agency slugs don't reveal which agencies exist. Memoized per request.
 */
export const getAgencyContext = cache(async (slug: string): Promise<AgencyContext> => {
  const user = await requireUser(`/a/${slug}`);
  const supabase = await createClient();

  const { data: agency } = await supabase
    .from("agencies")
    .select(
      "id, name, slug, state, county, city, jurisdiction, logo_path, primary_color, settings, status, is_demo, ai_monthly_budget_usd, created_at",
    )
    .eq("slug", slug)
    .maybeSingle();
  if (!agency) notFound();

  const { data: membership } = await supabase
    .from("memberships")
    .select("id, role, status, cohort_id")
    .eq("agency_id", agency.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!membership || membership.status === "disabled") notFound();

  return { user, agency: agency as Agency, membership: membership as AgencyContext["membership"] };
});

/**
 * Every agency page, Server Action and Route Handler calls this first. It checks membership
 * and (optionally) role. Row-level security enforces the same rules again in the database.
 */
export async function requireMembership(
  slug: string,
  roles?: MemberRole[],
): Promise<AgencyContext> {
  const ctx = await getAgencyContext(slug);
  if (ctx.agency.status !== "active") notFound();
  if (roles && !roles.includes(ctx.membership.role)) notFound();
  return ctx;
}

/** Staff who may build lessons and scenarios: admins, and FTOs when the agency lets them. */
export async function requireBuilder(slug: string): Promise<AgencyContext> {
  const ctx = await requireMembership(slug, ["admin", "fto"]);
  if (!canBuildTraining(ctx.agency, ctx.membership.role)) notFound();
  return ctx;
}

/** Admins, and FTOs where the agency lets them publish. They build courses, which trainees get as soon as they're assigned. */
export async function requirePublisher(slug: string): Promise<AgencyContext> {
  const ctx = await requireBuilder(slug);
  if (!mayPublish(ctx.agency, ctx.membership.role)) notFound();
  return ctx;
}
