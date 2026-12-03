import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { AiBudgetError } from "./gateway";
import { estimateCostUsd, formatUsd, type TokenCounts } from "./models";

/** This month's AI spend for an agency, in US dollars. Null: the platform's own spend on the shared library. */
export async function getMonthSpend(agencyId: string | null): Promise<number> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("agency_ai_month_spend", { p_agency_id: agencyId });
  if (error) throw new Error(`Couldn't read AI spend: ${error.message}`);
  return Number(data ?? 0);
}

/**
 * Stops a run that would take the agency past its monthly AI budget. Call it with an estimate
 * before every AI call; the platform admin sets each agency's budget. Work on the shared law
 * library (null) belongs to no agency and has no budget: only platform admins can start it.
 */
export async function assertWithinBudget(agency: { id: string; ai_monthly_budget_usd: number } | null, estimateUsd: number) {
  if (!agency) return;
  const spent = await getMonthSpend(agency.id);
  const budget = Number(agency.ai_monthly_budget_usd);
  if (spent + estimateUsd > budget) {
    throw new AiBudgetError(
      `This would take your agency past its AI budget: ${formatUsd(spent)} of ${formatUsd(budget)} used this month, and this run costs about ${formatUsd(estimateUsd)}. Your platform administrator can raise the budget.`,
    );
  }
}

/** The cost AI Gateway reported for a call, if it reported one. */
export function reportedCost(providerMetadata: unknown): number | null {
  const gateway = (providerMetadata as { gateway?: Record<string, unknown> } | undefined)?.gateway;
  const cost = Number(gateway?.cost);
  return gateway && gateway.cost != null && Number.isFinite(cost) && cost >= 0 ? cost : null;
}

/**
 * How often a member used an AI feature in the past 24 hours, for per-person limits. Counted from
 * usage rows, which members can't delete.
 */
export async function usesInPastDay(userId: string, feature: string): Promise<number> {
  const { count, error } = await createAdminClient()
    .from("ai_usage")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("feature", feature)
    .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
  if (error) throw new Error(`Couldn't count AI use: ${error.message}`);
  return count ?? 0;
}

type UsageInput = TokenCounts & {
  agencyId: string | null;
  /** Null: a visitor on a public link. */
  userId: string | null;
  feature: string;
  model: string;
  reportedCostUsd?: number | null;
  jobId?: string | null;
};

/**
 * Records one AI call against the agency's budget and returns its cost. Uses the gateway's own
 * figure when it gave one, otherwise the price table. A failed write is logged, never thrown: the
 * work has already been paid for.
 */
export async function recordUsage(u: UsageInput): Promise<number> {
  const cost = u.reportedCostUsd ?? estimateCostUsd(u.model, u);
  const admin = createAdminClient();
  const { error } = await admin.from("ai_usage").insert({
    agency_id: u.agencyId,
    user_id: u.userId,
    feature: u.feature,
    model: u.model,
    input_tokens: u.inputTokens ?? 0,
    output_tokens: u.outputTokens ?? 0,
    cost_usd: cost,
    generation_job_id: u.jobId ?? null,
  });
  if (error) console.error("ai_usage insert failed", error.message);
  return cost;
}
