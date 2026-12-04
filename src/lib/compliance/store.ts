import "server-only";
import { createClient } from "@/lib/supabase/server";
import { FINDING_COLUMNS, type CheckTarget } from "./check";
import type { CheckOverview, CheckState, Finding } from "./types";

// Reads of compliance checks. They run as the signed-in user: staff of the agency only.

/** Every lesson and scenario with its draft and published version, and how its latest check stands. */
export async function listCheckOverview(agencyId: string): Promise<CheckOverview[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("content_check_overview", { p_agency_id: agencyId });
  if (error) throw new Error(`Couldn't load the checks: ${error.message}`);
  return (data ?? []) as CheckOverview[];
}

/** The check that says most about a version: of exactly this text, or else of an older one. Null: never checked. */
export async function getContentCheck(agencyId: string, { kind, versionId }: CheckTarget): Promise<CheckState> {
  const supabase = await createClient();
  const state = (await listCheckOverview(agencyId)).find((o) => o.version_id === versionId);
  // Nothing in it yet, or archived.
  if (!state) return { check: null, running: false, lastError: null };
  const own = supabase.from("content_checks").select("id, outdated_by, finished_at, sources_checked, note").eq("agency_id", agencyId);
  const { data } = state.check_id
    ? await own.eq("id", state.check_id).maybeSingle()
    : await own.eq(kind === "lesson" ? "lesson_id" : "scenario_id", state.content_id).eq("status", "done").order("finished_at", { ascending: false }).limit(1).maybeSingle();
  const { running, last_error: lastError } = state;
  if (!data) return { check: null, running, lastError };
  const { data: findings } = await supabase.from("content_findings").select(FINDING_COLUMNS).eq("agency_id", agencyId).eq("check_id", data.id).order("sort_order").limit(200);
  const edited = !state.check_id;
  return {
    check: { id: data.id, current: !edited && !data.outdated_by, edited, outdatedBy: data.outdated_by, checkedAt: data.finished_at, sources: data.sources_checked, note: data.note, findings: (findings ?? []) as unknown as Finding[] },
    running,
    lastError,
  };
}
