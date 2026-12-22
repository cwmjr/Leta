// Which model each AI feature uses, and what it costs. Model IDs and prices come from AI Gateway's
// live model list (https://ai-gateway.vercel.sh/v1/models), checked on 2026-12-02. Prices change:
// recheck that list before changing a model, and update the table below with it.

export const MODELS = {
  /** Reads page images of scanned or flat forms and finds the cells to fill in. */
  formVision: "anthropic/claude-opus-5.5",
  /** Reads the agency's documents and proposes categories, procedures, rules and guidance. */
  libraryProposals: "anthropic/claude-opus-5.5",
  /** The same for a long manual, read in parts small enough for a cheaper model to be thorough. */
  libraryProposalParts: "anthropic/claude-haiku-5.5",
  /** Finds a document's title, version and dates on its first and last pages. */
  documentDetails: "anthropic/claude-haiku-5.5",
  /** Drafts a statute's elements and degrees, and briefs a court opinion, for an admin to verify. */
  legalAnalysis: "anthropic/claude-opus-5.5",
  /** Picks statutes and cases from the library that fit what an agency wants to train on. */
  trainingSuggestions: "anthropic/claude-opus-5.5",
  /** Plans and writes lessons and test scenarios from the agency's law, cases and documents. */
  lessonWriter: "anthropic/claude-opus-5.5",
  /** Checks lessons and scenarios against the law, cases and the agency's policy. */
  complianceCheck: "anthropic/claude-opus-5.5",
  /** Gives trainees feedback on practice writing, and scores free text on forms. */
  coach: "anthropic/claude-sonnet-5.5",
  /** Answers members' questions from the agency's law, cases and policy. */
  tutor: "anthropic/claude-sonnet-5.5",
  /** Embeddings for searching documents, law and cases by meaning. */
  embedding: "openai/text-embedding-3-small",
} as const;

/** Size of the embedding vectors stored with documents, law sections and cases. */
export const EMBEDDING_DIMENSIONS = 1536;

type Price = { input: number; output: number; cacheRead?: number; cacheWrite?: number };

/** US dollars per token. */
const PRICES: Record<string, Price> = {
  "anthropic/claude-opus-5.5": { input: 4e-6, output: 20e-6, cacheRead: 0.2e-6, cacheWrite: 5e-6 },
  "anthropic/claude-sonnet-5.5": { input: 2e-6, output: 10e-6, cacheRead: 0.1e-6, cacheWrite: 2.5e-6 },
  "anthropic/claude-haiku-5.5": { input: 0.1e-6, output: 0.5e-6, cacheRead: 0.01e-6, cacheWrite: 0.125e-6 },
  "openai/text-embedding-3-small": { input: 0.02e-6, output: 0 },
};

export type TokenCounts = {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
};

/**
 * Estimated cost in US dollars. Used to check the budget before a run, and to record a run's cost
 * when the gateway doesn't report one. Unknown models are priced like the most expensive one, so
 * an estimate is never too low.
 */
export function estimateCostUsd(model: string, tokens: TokenCounts): number {
  const price = PRICES[model] ?? PRICES[MODELS.libraryProposals];
  const cacheRead = tokens.cacheReadTokens ?? 0;
  const cacheWrite = tokens.cacheWriteTokens ?? 0;
  // inputTokens includes cached tokens; bill those at their own rates.
  const fresh = Math.max(0, (tokens.inputTokens ?? 0) - cacheRead - cacheWrite);
  const cost =
    fresh * price.input +
    cacheRead * (price.cacheRead ?? price.input) +
    cacheWrite * (price.cacheWrite ?? price.input) +
    (tokens.outputTokens ?? 0) * price.output;
  return Math.round(cost * 1e6) / 1e6;
}

/** Rough token count for English text (about four characters a token), for estimates only. */
export function roughTokens(text: string | number): number {
  const chars = typeof text === "number" ? text : text.length;
  return Math.ceil(chars / 4);
}

/** "$0.12", or "under 1¢" for tiny amounts. */
export function formatUsd(amount: number): string {
  if (amount > 0 && amount < 0.01) return "under 1¢";
  return `$${amount.toFixed(2)}`;
}

/** Below this, a run's cost isn't shown next to its button. */
export const SMALL_RUN_USD = 0.1;
/** " (about $0.26)" for a run worth mentioning, and nothing for a small one. */
export const aboutCost = (amount: number) => (amount < SMALL_RUN_USD ? "" : ` (about ${formatUsd(amount)})`);
