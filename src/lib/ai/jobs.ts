import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;

export type JobKind = "form_field_detection" | "library_proposals";

/** Records the start of an AI run, as the signed-in admin. Returns the job id. */
export async function startJob(
  supabase: Db,
  job: { agencyId: string; userId: string; kind: JobKind; model: string; input: Record<string, unknown> },
): Promise<string> {
  const { data, error } = await supabase
    .from("generation_jobs")
    .insert({ agency_id: job.agencyId, created_by: job.userId, kind: job.kind, model: job.model, input: job.input })
    .select("id")
    .single();
  if (error || !data) throw new Error(`Couldn't record the AI run: ${error?.message ?? "no id"}`);
  return data.id as string;
}

export async function finishJob(
  supabase: Db,
  jobId: string,
  result: { ok: boolean; costUsd: number; summary?: Record<string, unknown>; error?: string },
) {
  const { error } = await supabase
    .from("generation_jobs")
    .update({
      status: result.ok ? "succeeded" : "failed",
      finished_at: new Date().toISOString(),
      cost_usd: result.costUsd,
      summary: result.summary ?? {},
      error: result.error?.slice(0, 2000) ?? null,
    })
    .eq("id", jobId);
  if (error) console.error("generation_jobs update failed", error.message);
}
