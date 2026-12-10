// What an entry in the activity log says, in words. Pure.

const ACTIONS: Record<string, string> = {
  "agency.created": "Created the agency",
  "agency.updated": "Changed the agency's details or AI budget",
  "agency.settings_updated": "Changed the settings",
  "member.invited": "Invited someone",
  "member.invites_resent": "Sent everyone's invitations again",
  "member.updated": "Changed someone's details",
  "member.disabled": "Took away someone's access",
  "member.enabled": "Gave someone access again",
  "pairing.added": "Paired a trainee with an FTO",
  "pairing.removed": "Ended a pairing",
  "member.cohort": "Moved trainees to another cohort",
  "module.published": "Published a module",
  "module.unpublished": "Took back a module",
  "module.archived": "Archived a module",
  "module.deleted": "Deleted a module",
  "module.copied_from_demo": "Copied a demo module",
  "module.added_starter": "Added a starter module",
  "lesson.published": "Published a lesson",
  "lesson.deleted": "Deleted a lesson",
  "scenario.published": "Published a scenario",
  "scenario.deleted": "Deleted a scenario",
  "assignment.created": "Assigned work",
  "assignment.changed": "Changed an assignment",
  "assignment.deleted": "Deleted an assignment",
  "work.approved": "Approved a test",
  "work.returned": "Sent a test back for changes",
  "work.reopened": "Opened a review again",
  "finding.dismissed": "Dismissed a compliance finding",
  "finding.legal_review": "Set a compliance finding aside for legal review",
  "finding.reopened": "Opened a compliance finding again",
  "footage.added": "Added footage",
  "footage.changed": "Changed footage",
  "footage.deleted": "Deleted footage",
  "law_source.deleted": "Deleted a code",
  "case.deleted": "Deleted a case",
  "case.treatment_set": "Recorded whether a case is still good law",
  "training.statutes_removed": "Took statutes out of the training set",
  "share_link.created": "Made a public link",
  "share_link.revoked": "Turned off a public link",
  "support.granted": "Let support look at the agency",
  "support.ended": "Ended support's access",
};

/** "Published a lesson". An action this doesn't know is still readable. */
export function describeAction(action: string): string {
  if (ACTIONS[action]) return ACTIONS[action];
  const text = action.replace(/[._]+/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What it was about and why, from what was stored with it. */
export function describeDetails(details: Record<string, unknown>): { about: string; reason: string } {
  const text = (key: string) => (typeof details[key] === "string" ? (details[key] as string).trim() : "");
  return { about: text("title") || text("name"), reason: text("note") || text("reason") };
}

export type LoggedEvent = { id: number; actor_id: string | null; action: string; target_type: string | null; target_id: string | null; details: Record<string, unknown>; created_at: string };

/** The people an entry is about, by user id: the FTO and trainee of a pairing, or who was invited, changed or reviewed. */
export function peopleIn(e: Pick<LoggedEvent, "target_type" | "target_id" | "details">, userOf: ReadonlyMap<string, string>): string[] {
  const many = (key: string) => (Array.isArray(e.details[key]) ? (e.details[key] as unknown[]) : [e.details[key]]);
  // One pairing, or several at once: an FTO with many trainees, or a trainee with many FTOs.
  const paired = [...many("traineeUserIds"), e.details.traineeUserId, e.details.ftoUserId, ...many("ftoUserIds")].filter((x): x is string => typeof x === "string").slice(0, 20);
  if (paired.length) return paired;
  if (!e.target_id) return [];
  if (e.target_type === "user") return [e.target_id];
  const user = userOf.get(e.target_id);
  return user ? [user] : [];
}
