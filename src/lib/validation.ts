import type { z } from "zod";
import type { ActionState } from "@/lib/types";

/** First message per field, for showing next to inputs. */
export function toFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) out[String(issue.path[0] ?? "_")] ??= issue.message;
  return out;
}

export function invalid(error: z.ZodError): ActionState {
  const fieldErrors = toFieldErrors(error);
  return { ok: false, fieldErrors, message: fieldErrors._ };
}

/** Friendly message for the Postgres errors our tables raise most often. */
export function dbErrorMessage(error: { code?: string; message?: string } | null, fallback: string): string {
  if (!error) return fallback;
  if (error.code === "23505") return "Something with that name already exists.";
  if (error.code === "23514") return "Some values are outside what's allowed.";
  if (error.code === "42501") return error.message?.includes("row-level security") ? "You don't have permission to do that." : (error.message ?? fallback);
  if (error.code === "22023" || error.code === "P0002") return error.message ?? fallback;
  return fallback;
}

/** "" -> null, otherwise the trimmed string. */
export const emptyToNull = (v: FormDataEntryValue | null) => {
  const s = typeof v === "string" ? v.trim() : "";
  return s === "" ? null : s;
};
