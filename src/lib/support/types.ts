// Support access: an agency's admin lets one of the platform's people look, for a while. What they can see comes from one
// database function, support_read(), which writes down every look.

import type { MemberRole, MemberStatus } from "@/lib/types";

export const SUPPORT_SECTIONS = { overview: "Overview", people: "People", library: "Library", training: "Lessons and scenarios", work: "Assignments and tests", activity: "Activity" } as const;
export type SupportSection = keyof typeof SUPPORT_SECTIONS;
export const isSupportSection = (s: string): s is SupportSection => s in SUPPORT_SECTIONS;

/** What to tell an admin before they let someone in. */
export const SUPPORT_SEES = "How your agency is set up, the names and roles of your people, titles and status of your library, lessons and scenarios, test results, and your activity log.";
export const SUPPORT_NEVER_SEES = "What trainees wrote, scenario answers, conversations with the tutor, footage or files. They can't change anything.";

export const SUPPORT_HOURS = { "4": "4 hours", "24": "1 day", "72": "3 days", "168": "7 days" } as const;

export type SupportGrant = { id: string; name: string | null; grantedBy: string | null; reason: string; createdAt: string; expiresAt: string; revokedAt: string | null; live: boolean };
export type SupportOverview = { grants: SupportGrant[]; log: { at: string; name: string | null; target: string | null }[] };
export type SupportContact = { id: string; full_name: string; email: string };

type Problem = { what: string; error: string; at: string };
export type SupportData = {
  overview: { agency: { name: string; state: string | null; jurisdiction: string | null; status: string; settings: Record<string, unknown>; budget: number }; counts: Record<string, number>; problems: Problem[] };
  people: { name: string; email: string; role: MemberRole; status: MemberStatus; cohort: string | null; invitedAt: string; activatedAt: string | null; pairs: number }[];
  library: {
    documents: { title: string; type: string; status: string; error: string | null; sections: number; fileName: string; sizeBytes: number; at: string }[];
    forms: { title: string; archived: boolean; published: number | null; draft: boolean }[];
    procedures: { title: string; steps: number; archived: boolean }[];
    statutes: { total: number; verified: number };
    cases: number;
  };
  training: {
    lessons: { module: string; moduleStatus: string; title: string; archived: boolean; published: boolean; draft: boolean; finished: number }[];
    scenarios: { title: string; pool: string; archived: boolean; published: boolean; draft: boolean; attempts: number }[];
  };
  work: {
    assignments: { title: string; dueAt: string | null; archived: boolean; people: number }[];
    attempts: { name: string; scenario: string; practice: boolean; status: string; startedAt: string; submittedAt: string | null; returnedAt: string | null; releasedAt: string | null; percent: number | null; waiting: number | null }[];
  };
  activity: { at: string; name: string | null; action: string; about: string | null }[];
};
