import "server-only";
import { createClient } from "@/lib/supabase/server";

export type SetupStep = { title: string; note: string; path: string; done: boolean };

/** What a new agency sets up before its trainees can start, in order. Admins only. */
export async function setupSteps(agencyId: string): Promise<SetupStep[]> {
  const supabase = await createClient();
  const count = async (query: PromiseLike<{ count: number | null }>) => ((await query).count ?? 0) > 0;
  const head = { count: "exact", head: true } as const;
  const [documents, law, modules, scenarios, people, pairs, assignments] = await Promise.all([
    count(supabase.from("standards_documents").select("id", head).eq("agency_id", agencyId)),
    count(supabase.from("agency_training_statutes").select("id", head).eq("agency_id", agencyId)),
    count(supabase.from("modules").select("id", head).eq("agency_id", agencyId).eq("status", "published")),
    count(supabase.from("scenarios").select("id", head).eq("agency_id", agencyId).not("current_version_id", "is", null)),
    count(supabase.from("memberships").select("id", head).eq("agency_id", agencyId).eq("role", "trainee").neq("status", "disabled")),
    count(supabase.from("fto_trainees").select("fto_user_id", head).eq("agency_id", agencyId)),
    count(supabase.from("assignments").select("id", head).eq("agency_id", agencyId)),
  ]);
  return [
    { title: "Upload Your Policy and Report Manual", note: "AI bases everything it writes on these.", path: "/admin/library/documents", done: documents },
    { title: "Choose Statutes and Cases", note: "Lessons, scenarios and the tutor use only these.", path: "/admin/library/training-set", done: law },
    { title: "Publish a Module", note: "Add the ready-made Report Writing Basics, or plan one with AI.", path: "/studio", done: modules },
    { title: "Publish a Scenario", note: "A call for trainees to work through, with its answers.", path: "/studio/scenarios", done: scenarios },
    { title: "Invite Trainees and FTOs", note: "They get an email to set a password.", path: "/admin/people", done: people },
    { title: "Assign FTOs to Trainees", note: "FTOs review and assign work for their trainees.", path: "/admin/people?show=unpaired", done: pairs },
    { title: "Make the First Assignment", note: "Lessons, scenarios or both.", path: "/test/assignments/new", done: assignments },
  ];
}
