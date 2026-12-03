// What a public link gives a visitor (get_shared_content in 20261206000100_demo_share.sql).

import type { Block } from "@/lib/learn/blocks";
import type { LessonSource } from "@/lib/learn/types";

export type SharedLessonSummary = { id: string; title: string; summary: string; exercises: number };

export type SharedLesson = {
  id: string;
  title: string;
  summary: string;
  version_id: string;
  blocks: Block[];
  objectives: string[];
  sources: Pick<LessonSource, "kind" | "ref" | "label" | "excerpt" | "law_section_id" | "case_id" | "body_hash">[];
};

export type SharedContent = {
  target: "module" | "lesson";
  practice_ai: boolean;
  /** Only for a link to a whole module. */
  module: { title: string; description: string } | null;
  lessons: SharedLessonSummary[];
  /** The lesson asked for, or the only one a lesson link has. */
  lesson: SharedLesson | null;
};

export type ShareEventKind = "view" | "exercise" | "practice_ai" | "lesson_complete";

/** A link with its numbers, for platform admins (share_links_overview). */
export type ShareLinkRow = {
  id: string;
  agency_id: string;
  target: "module" | "lesson";
  module_id: string | null;
  lesson_id: string | null;
  token: string;
  label: string;
  practice_ai_enabled: boolean;
  ai_daily_limit: number;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
  title: string | null;
  published: boolean;
  visitors: number;
  views: number;
  exercises: number;
  ai_uses: number;
  completions: number;
  last_used_at: string | null;
};

export type ShareLinkState = "on" | "off" | "expired" | "unpublished";

/** Why a link does or doesn't open right now. */
export function linkState(link: Pick<ShareLinkRow, "revoked_at" | "expires_at" | "published">, now = Date.now()): ShareLinkState {
  if (link.revoked_at) return "off";
  if (link.expires_at && new Date(link.expires_at).getTime() <= now) return "expired";
  return link.published ? "on" : "unpublished";
}

/** The end of a day chosen in a date box, or null for no end. Days end when they end in UTC-12, so a link never stops early. */
export function endOfDay(date: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) ? new Date(`${date}T23:59:59-12:00`).toISOString() : null;
}

/** The day endOfDay was given, however the reader's clock is set. */
export const lastDay = (expiresAt: string) => new Date(expiresAt).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "Etc/GMT+12" });

export const MAX_SHARED_WRITING_CHARS = 6_000;
