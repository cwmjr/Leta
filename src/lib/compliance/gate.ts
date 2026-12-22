import "server-only";
import { isAiConfigured } from "@/lib/ai/gateway";
import type { ActionState } from "@/lib/types";
import type { CheckTarget } from "./check";
import { getContentCheck } from "./store";
import { isBlocking } from "./types";

/** What publishing still needs: a check of this exact text, or a reason to publish anyway. */
export type PublishState = ActionState & { needs?: "check" | "reason" };

/**
 * Whether a draft may be published, and the reason to record with it. Anything goes with a reason. The database
 * refuses too when something serious is open without one.
 */
export async function publishGate(agencyId: string, target: CheckTarget, note: string): Promise<{ ok: true; note: string } | (PublishState & { ok: false })> {
  const reason = note.trim().slice(0, 2_000);
  if (reason) return { ok: true, note: reason };
  const { check } = await getContentCheck(agencyId, target);
  if (!check?.current) {
    // Without AI nobody could ever publish.
    return isAiConfigured() ? { ok: false, needs: "check", message: "It has to be checked first." } : { ok: true, note: "Published without a compliance check: checks weren't available." };
  }
  const open = check.findings.filter(isBlocking).length;
  if (!open) return { ok: true, note: "" };
  return { ok: false, needs: "reason", message: `${open === 1 ? "1 serious finding is" : `${open} serious findings are`} open. Fix or dismiss ${open === 1 ? "it" : "them"} first.` };
}
