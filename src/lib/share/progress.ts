// A visitor's progress through shared lessons, kept in their browser. Nothing here can be trusted by the
// server, and nothing needs to be: it's only for the person looking at it.

import type { SavedAttempt } from "@/lib/learn/types";

export type SharedProgress = { attempts: Record<string, SavedAttempt>; passed: string[]; completed: boolean };

const keyOf = (linkKey: string, lessonId: string) => `leta:share:${linkKey}:${lessonId}`;

export function parseProgress(raw: string | null): SharedProgress | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<SharedProgress> | null;
    if (!p || typeof p !== "object" || typeof p.attempts !== "object" || p.attempts === null || !Array.isArray(p.passed)) return null;
    return { attempts: p.attempts, passed: p.passed.filter((x) => typeof x === "string"), completed: p.completed === true };
  } catch {
    return null;
  }
}

export function readProgress(linkKey: string, lessonId: string): SharedProgress | null {
  try {
    return parseProgress(localStorage.getItem(keyOf(linkKey, lessonId)));
  } catch {
    return null; // Storage can be blocked. The lesson still works.
  }
}

export function writeProgress(linkKey: string, lessonId: string, progress: SharedProgress): void {
  try {
    localStorage.setItem(keyOf(linkKey, lessonId), JSON.stringify(progress));
  } catch {}
}
