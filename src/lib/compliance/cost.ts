import { MODELS, estimateCostUsd } from "@/lib/ai/models";

/** About what one check costs, shown before a run. The real cost is recorded against the agency's budget. */
export const CHECK_COST = estimateCostUsd(MODELS.complianceCheck, { inputTokens: 35_000, outputTokens: 6_000 });
