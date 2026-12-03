import "server-only";
import { embed, embedMany } from "ai";
import { gatewayOptions, isAiConfigured } from "./gateway";
import { EMBEDDING_DIMENSIONS, MODELS, estimateCostUsd, roughTokens } from "./models";
import { assertWithinBudget, recordUsage } from "./usage";

export type BudgetedAgency = { id: string; ai_monthly_budget_usd: number };

/** The model reads at most 8,191 tokens per text; legal text runs close to three characters a token. */
const MAX_EMBED_CHARS = 24_000;
/** Kept well under the provider's limit of 300,000 tokens per request. */
const MAX_BATCH_CHARS = 400_000;
const MAX_BATCH_ITEMS = 500;

/** Groups texts into requests that stay under the provider's size limits, in order. */
export function embeddingBatches(values: string[]): string[][] {
  const batches: string[][] = [];
  let chars = 0;
  for (const v of values.map((t) => t.slice(0, MAX_EMBED_CHARS))) {
    const last = batches.at(-1);
    if (!last || last.length >= MAX_BATCH_ITEMS || chars + v.length > MAX_BATCH_CHARS) {
      batches.push([v]);
      chars = v.length;
    } else {
      last.push(v);
      chars += v.length;
    }
  }
  return batches;
}

/**
 * Embeds texts for search by meaning, checking the agency's budget first and recording the usage.
 * A null agency is the shared law library. Very long texts are embedded by their beginning.
 */
export async function embedTexts(
  agency: BudgetedAgency | null,
  userId: string,
  feature: string,
  values: string[],
): Promise<{ embeddings: number[][]; costUsd: number }> {
  if (values.length === 0) return { embeddings: [], costUsd: 0 };
  const batches = embeddingBatches(values);
  const tokens = batches.flat().reduce((n, v) => n + roughTokens(v), 0);
  await assertWithinBudget(agency, estimateCostUsd(MODELS.embedding, { inputTokens: tokens }));

  const agencyId = agency?.id ?? null;
  const embeddings: number[][] = [];
  let costUsd = 0;
  for (const batch of batches) {
    const result = await embedMany({
      model: MODELS.embedding,
      values: batch,
      maxParallelCalls: 4,
      providerOptions: gatewayOptions({ userId, agencyId, feature }),
    });
    costUsd += await recordUsage({ agencyId, userId, feature, model: MODELS.embedding, inputTokens: result.usage.tokens });
    embeddings.push(...result.embeddings);
  }
  const wrong = embeddings.find((e) => e.length !== EMBEDDING_DIMENSIONS);
  if (wrong) throw new Error(`Embeddings came back with ${wrong.length} dimensions, expected ${EMBEDDING_DIMENSIONS}.`);
  return { embeddings, costUsd };
}

/**
 * Embeds a search query, or returns null when AI is off, over budget or failing: search then falls
 * back to keywords.
 */
export async function embedQuery(agency: BudgetedAgency, userId: string | null, feature: string, query: string): Promise<number[] | null> {
  if (!isAiConfigured()) return null;
  try {
    await assertWithinBudget(agency, estimateCostUsd(MODELS.embedding, { inputTokens: roughTokens(query) }));
    const result = await embed({
      model: MODELS.embedding,
      value: query.slice(0, MAX_EMBED_CHARS),
      providerOptions: gatewayOptions({ userId, agencyId: agency.id, feature }),
    });
    await recordUsage({ agencyId: agency.id, userId, feature, model: MODELS.embedding, inputTokens: result.usage.tokens });
    return result.embedding;
  } catch (error) {
    console.error("Search embedding failed; using keywords only", error);
    return null;
  }
}
