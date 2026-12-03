/** Whether a moment is in the past. Nothing is never past. */
export const hasPassed = (iso: string | null): boolean => iso !== null && new Date(iso).getTime() <= Date.now();

/** The time now, for handing to a browser whose own clock may be wrong. */
export const nowIso = () => new Date().toISOString();
