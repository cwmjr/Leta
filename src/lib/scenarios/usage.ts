import "server-only";
import { lessonsByLaw } from "@/lib/learn/store";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";

type Row = { law_section_id: string | null; case_id: string | null; version: { scenario: { title: string; archived_at: string | null } } };

/** Titles of the published lessons and scenarios that rely on each statute and case, by its id. */
export async function contentByLaw(agencyId: string): Promise<Map<string, string[]>> {
  const supabase = await createClient();
  const [lessons, rows] = await Promise.all([
    lessonsByLaw(agencyId),
    fetchAll<Row>(
      (from, to) =>
        supabase
          .from("scenario_sources")
          .select("law_section_id, case_id, version:scenario_versions!inner(status, scenario:scenarios!scenario_versions_agency_id_scenario_id_fkey!inner(title, archived_at))")
          .eq("agency_id", agencyId)
          .eq("version.status", "published")
          .in("kind", ["law", "case"])
          .order("id")
          .range(from, to) as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>,
    ),
  ]);
  const out = new Map([...lessons].map(([id, titles]) => [id, [...titles]]));
  for (const r of rows) {
    const id = r.law_section_id ?? r.case_id;
    if (id && !r.version.scenario.archived_at) out.set(id, [...new Set([...(out.get(id) ?? []), r.version.scenario.title])]);
  }
  return out;
}
