import "server-only";
import type { TaskType } from "@/lib/scenarios/content";
import { createClient } from "@/lib/supabase/server";
import { buildSteps, type BuildCounts, type BuildStep } from "./steps";

/** How far an agency is with each step of setting up training. Reads as the signed-in admin. */
export async function loadBuildSteps(agencyId: string): Promise<{ steps: BuildStep[]; counts: BuildCounts }> {
  const supabase = await createClient();
  const head = { count: "exact", head: true } as const;
  const counted = async (query: PromiseLike<{ count: number | null }>) => (await query).count ?? 0;
  const of = (table: string) => supabase.from(table).select("id", head).eq("agency_id", agencyId);
  const [policyDocs, reportManuals, categories, objectives, procedures, rules, statutes, cases, reportTypes, videos, forms, modules, publishedModules, tests, publishedTests] = await Promise.all([
    counted(of("standards_documents").neq("doc_type", "report_manual")),
    counted(of("standards_documents").eq("doc_type", "report_manual")),
    counted(of("categories").is("archived_at", null)),
    counted(of("objectives")),
    counted(of("procedures")),
    counted(of("policy_rules")),
    counted(of("agency_training_statutes")),
    counted(of("agency_training_cases")),
    counted(of("report_types").is("archived_at", null)),
    counted(of("video_assets")),
    counted(of("department_forms")),
    counted(of("modules").neq("status", "archived")),
    counted(of("modules").eq("status", "published")),
    counted(of("scenarios").is("archived_at", null)),
    counted(of("scenarios").is("archived_at", null).not("current_version_id", "is", null)),
  ]);
  const counts = { policyDocs, reportManuals, categories, objectives, procedures, rules, statutes, cases, reportTypes, videos, forms, modules, publishedModules, tests, publishedTests };
  return { steps: buildSteps(counts), counts };
}

/**
 * What a test made in Build can ask of trainees here, besides a report: questions always, and the law, forms and
 * procedures when the agency has some to test on.
 */
export async function availableTasks(agencyId: string): Promise<TaskType[]> {
  const supabase = await createClient();
  const head = { count: "exact", head: true } as const;
  const [{ count: statutes }, { count: forms }, { count: procedures }] = await Promise.all([
    supabase.from("agency_training_statutes").select("id", head).eq("agency_id", agencyId),
    supabase.from("department_forms").select("id", head).eq("agency_id", agencyId).is("archived_at", null).not("current_version_id", "is", null),
    supabase.from("procedures").select("id", head).eq("agency_id", agencyId),
  ]);
  return ["questions", ...((statutes ?? 0) > 0 ? (["legal"] as const) : []), ...((forms ?? 0) > 0 ? (["forms"] as const) : []), ...((procedures ?? 0) > 0 ? (["procedure"] as const) : [])];
}
