import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { requirePlatformAdmin, type SessionUser } from "@/lib/auth/dal";
import { requireMembership } from "@/lib/tenant/guards";
import type { Agency } from "@/lib/types";
import { lawPaths } from "./paths";

export type Db = Awaited<ReturnType<typeof createClient>>;

/**
 * Whose legal library is being changed. A null agency is the shared library, which platform admins
 * run and every agency can use.
 */
export type LawOwner = {
  agency: Agency | null;
  agencyId: string | null;
  user: SessionUser;
  paths: ReturnType<typeof lawPaths>;
};

/**
 * Checks that the caller may change this library: a platform admin for the shared one (null), an
 * agency admin for the agency's own. Every law action calls this first; row-level security checks
 * the same thing again.
 */
export async function requireLawOwner(slug: string | null): Promise<LawOwner> {
  if (slug === null) {
    const user = await requirePlatformAdmin();
    return { agency: null, agencyId: null, user, paths: lawPaths(null) };
  }
  const { agency, user } = await requireMembership(slug, ["admin"]);
  return { agency, agencyId: agency.id, user, paths: lawPaths(slug) };
}

/** Limits a query on law_sources, law_sections or case_law to one library. */
export function ownedBy<Q>(query: Q, owner: Pick<LawOwner, "agencyId">): Q {
  // Spelled out because the query builder's own type is too deep for a generic constraint.
  const q = query as unknown as { is(column: string, value: null): Q; eq(column: string, value: string): Q };
  return owner.agencyId === null ? q.is("agency_id", null) : q.eq("agency_id", owner.agencyId);
}
