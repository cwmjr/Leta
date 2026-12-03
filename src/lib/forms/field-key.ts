// Field keys identify a cell in answer keys and submissions: lowercase snake_case, starting with
// a letter, at most 63 characters, unique within a form version.

export const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]{0,62}$/;

/** "Suspect DOB (mm/dd)" -> "suspect_dob_mm_dd". Falls back to "field" when nothing usable is left. */
export function toFieldKey(raw: string): string {
  const key = raw
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "f_$1")
    .slice(0, 63)
    .replace(/_+$/, "");
  return key || "field";
}

/** Returns `base` or, if taken, base_2, base_3, ... (kept within 63 characters). */
export function uniqueKey(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `_${n}`;
    const candidate = `${base.slice(0, 63 - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}
