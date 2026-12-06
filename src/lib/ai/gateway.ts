import "server-only";
import { GatewayAuthenticationError, GatewayError, GatewayRateLimitError, type GatewayProviderOptions } from "@ai-sdk/gateway";

/**
 * True when this server can reach AI Gateway: an API key, a pulled OIDC token (local
 * development after `vercel env pull`), or a Vercel deployment (OIDC is automatic there).
 */
export function isAiConfigured(): boolean {
  return Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL === "1");
}

/**
 * Gateway options for every Elassan request. Spend is attributed to the user and tagged with the
 * feature and agency for AI Gateway's reports; a null agency is work on the shared law library, and a
 * null user is a visitor on a public link, or the server checking content again after a source changed.
 * Prompts are only routed to providers that don't train on them. Set AI_ZERO_DATA_RETENTION=true
 * to also require zero data retention (Vercel Pro or Enterprise only; requests fail on Hobby).
 */
export function gatewayOptions(opts: { userId: string | null; agencyId: string | null; feature: string }) {
  const gateway = {
    user: opts.userId ?? (opts.feature === "compliance_check" ? "server" : "public-link"),
    tags: [`feature:${opts.feature}`, opts.agencyId ? `agency:${opts.agencyId}` : "platform"],
    disallowPromptTraining: true,
    ...(process.env.AI_ZERO_DATA_RETENTION === "true" ? { zeroDataRetention: true } : {}),
  } satisfies GatewayProviderOptions;
  return { gateway };
}

/** Thrown before a run that would take an agency past its monthly AI budget. */
export class AiBudgetError extends Error {
  readonly name = "AiBudgetError";
}

/** Thrown when AI features are used on a server with no gateway credentials. */
export class AiNotConfiguredError extends Error {
  readonly name = "AiNotConfiguredError";
  constructor() {
    super("AI isn't set up on this server yet. Ask your platform administrator to connect AI Gateway.");
  }
}

function unwrap(error: unknown): unknown {
  // The AI SDK retries failed calls and then throws a RetryError holding the last failure.
  if (error && typeof error === "object" && "lastError" in error && (error as { lastError?: unknown }).lastError) {
    return (error as { lastError: unknown }).lastError;
  }
  return error;
}

/** A message an admin can act on, for any error from an AI call. Details go to the server log. */
export function aiErrorMessage(error: unknown, fallback = "The AI request didn't work. Try again in a minute."): string {
  const e = unwrap(error);
  if (e instanceof AiBudgetError || e instanceof AiNotConfiguredError) return e.message;
  console.error("AI call failed", e);
  // The AI SDK puts an error of its own in place of the gateway's when signing in fails.
  if (GatewayAuthenticationError.isInstance(e) || (e instanceof Error && e.message.includes("unauthenticated-ai-gateway"))) {
    return "This server couldn't sign in to AI Gateway. Ask your platform administrator to check its AI Gateway key or token.";
  }
  if (GatewayRateLimitError.isInstance(e)) return "AI is busy right now. Wait a minute and try again.";
  if (GatewayError.isInstance(e) && e.statusCode === 402) {
    return "The platform's AI Gateway credits or spending limit have run out. Ask your platform administrator to top them up.";
  }
  if (GatewayError.isInstance(e) && e.statusCode === 403) {
    // e.g. "customer_verification_required": the Vercel team has no payment method on file yet.
    return /credit card|payment/i.test(e.message)
      ? "AI Gateway isn't activated for this platform yet: its Vercel team needs a payment method on file. Ask your platform administrator."
      : "AI Gateway refused the request. Ask your platform administrator to check the AI Gateway settings in Vercel.";
  }
  return fallback;
}
