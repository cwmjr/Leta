import "server-only";
import { UNAVAILABLE } from "@/lib/unavailable";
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

/** Why a call failed, for whoever runs the platform. Goes to the server log only. */
function operatorNote(e: unknown): string {
  if (e instanceof AiBudgetError || e instanceof AiNotConfiguredError) return e.message;
  // The AI SDK puts an error of its own in place of the gateway's when signing in fails.
  if (GatewayAuthenticationError.isInstance(e) || (e instanceof Error && e.message.includes("unauthenticated-ai-gateway"))) return "This server couldn't sign in to AI Gateway. Check its AI Gateway key or token.";
  if (GatewayError.isInstance(e) && e.statusCode === 402) return "AI Gateway credits or the spending limit have run out. Top them up in Vercel.";
  if (GatewayError.isInstance(e) && e.statusCode === 403) {
    // e.g. "customer_verification_required": the Vercel team has no payment method on file yet.
    return /credit card|payment/i.test(e.message) ? "AI Gateway isn't activated: its Vercel team needs a payment method on file." : "AI Gateway refused the request. Check the AI Gateway settings in Vercel.";
  }
  return "AI call failed.";
}

/** A message for the person who asked, for any error from an AI call. What really happened goes to the server log. */
export function aiErrorMessage(error: unknown, fallback = "That didn't work. Try again in a minute."): string {
  const e = unwrap(error);
  console.error(operatorNote(e), e);
  if (GatewayRateLimitError.isInstance(e)) return "Elassan is busy right now. Wait a minute and try again.";
  if (e instanceof AiBudgetError || e instanceof AiNotConfiguredError || GatewayAuthenticationError.isInstance(e) || (e instanceof Error && e.message.includes("unauthenticated-ai-gateway"))) return UNAVAILABLE;
  if (GatewayError.isInstance(e) && (e.statusCode === 402 || e.statusCode === 403)) return UNAVAILABLE;
  return fallback;
}
