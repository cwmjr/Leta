import "server-only";
import { isUnavailable } from "@/lib/unavailable";
import { after } from "next/server";
import { isAiConfigured } from "@/lib/ai/gateway";
import type { Db } from "@/lib/law/owner";
import { mapLimit } from "@/lib/map-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Agency } from "@/lib/types";
import { CheckError, runCheck, type CheckTarget } from "./check";

const AT_ONCE = 3;
/** A check takes one to two minutes, so none starts later than this before the time is up. */
const CHECK_MS = 150_000;

/**
 * Checks published lessons and scenarios again whose sources changed, for as long as there's time. Runs as the
 * server, each on its own agency's AI budget, and returns only how many: whoever changes shared law can't see
 * the agencies that use it. What's left waits for the daily run, or for staff on the Compliance page.
 */
export async function recheckOutdated({ agencyId, timeLimitMs }: { agencyId?: string; timeLimitMs: number }): Promise<{ checked: number; failed: number }> {
  const until = Date.now() + timeLimitMs - CHECK_MS;
  const result = { checked: 0, failed: 0 };
  if (!isAiConfigured()) return result;
  const admin = createAdminClient() as unknown as Db;
  const { data, error } = await admin.rpc("outdated_content", { p_limit: 60, p_agency_id: agencyId ?? null });
  if (error) throw new Error(`Couldn't list what to check again: ${error.message}`);
  const due = (data ?? []) as { agency_id: string; lesson_version_id: string | null; scenario_version_id: string | null }[];
  if (!due.length) return result;
  const { data: agencies } = await admin.from("agencies").select("id, name, slug, state, county, city, jurisdiction, logo_path, primary_color, settings, status, is_demo, ai_monthly_budget_usd, created_at").in("id", [...new Set(due.map((d) => d.agency_id))]);
  const byId = new Map(((agencies ?? []) as Agency[]).map((a) => [a.id, a]));
  const broke = new Set<string>();

  await mapLimit(due, AT_ONCE, async (d) => {
    const agency = byId.get(d.agency_id);
    if (!agency || broke.has(agency.id) || Date.now() > until) return;
    const target: CheckTarget = d.lesson_version_id ? { kind: "lesson", versionId: d.lesson_version_id } : { kind: "scenario", versionId: d.scenario_version_id! };
    try {
      await runCheck({ supabase: admin, agency, userId: null }, target, "source_changed");
      result.checked++;
    } catch (e) {
      result.failed++;
      if (!(e instanceof CheckError)) console.error("Checking content again failed", e);
      // An empty budget would stop the agency's others too.
      else if (isUnavailable(e.message)) broke.add(agency.id);
    }
  });
  return result;
}

/** What the one who changed a source is told. */
export const recheckNote = () => (isAiConfigured() ? " Published lessons and scenarios that rely on it are being checked again." : "");

/**
 * The same, for after the response to someone who changed a source: the agency's, or every agency's for shared law.
 * The action that changed it shares its time limit, so a slow one says when it started.
 */
export function recheckAfter(agencyId: string | null, startedAt = Date.now()) {
  after(async () => {
    try {
      await recheckOutdated({ agencyId: agencyId ?? undefined, timeLimitMs: 280_000 - (Date.now() - startedAt) });
    } catch (error) {
      console.error("Checking content again failed", error);
    }
  });
}
