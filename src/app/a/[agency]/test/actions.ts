"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import type { SaveWorkState } from "@/components/scenario/workspace";
import { recordAudit } from "@/lib/audit";
import { isUuid } from "@/lib/learn/store";
import type { LessonForm } from "@/lib/learn/types";
import { scoreSubmission } from "@/lib/scenarios/score";
import { getSubmission } from "@/lib/scenarios/store";
import { workSchema } from "@/lib/scenarios/work";
import { loadWorkForm } from "@/lib/scenarios/workspace";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import type { ActionState, MemberRole } from "@/lib/types";
import { dbErrorMessage } from "@/lib/validation";

const STAFF: MemberRole[] = ["admin", "fto"];
const RELOAD: ActionState = { ok: false, message: "Reload the page and try again." };
const refresh = (slug: string) => revalidatePath(`/a/${slug}`, "layout");

// ---------------------------------------------------------------------------------------------
// Doing the work. The database checks who may do what, and the clock.
// ---------------------------------------------------------------------------------------------
/** Starts an attempt, or opens the one that's under way. */
export async function startWork(slug: string, scenarioId: string, assignmentId: string | null): Promise<ActionState> {
  await requireMembership(slug);
  if (!isUuid(scenarioId) || (assignmentId !== null && !isUuid(assignmentId))) return RELOAD;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_submission", { p_scenario_id: scenarioId, p_assignment_id: assignmentId });
  if (error) return { ok: false, message: dbErrorMessage(error, "The scenario couldn't be started. Try again.") };
  refresh(slug);
  redirect(`/a/${slug}/test/work/${data}`);
}

export async function saveWork(slug: string, submissionId: string, work: unknown, rev: number): Promise<SaveWorkState> {
  await requireMembership(slug);
  const parsed = workSchema.safeParse(work);
  if (!parsed.success || !isUuid(submissionId) || !Number.isInteger(rev)) return { ok: false, message: parsed.error?.issues[0]?.message ?? RELOAD.message };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_submission_work", { p_submission_id: submissionId, p_work: parsed.data, p_rev: rev });
  // The database refused for a reason that trying again won't change: handed in, out of time, or open elsewhere.
  if (error) return { ok: false, message: dbErrorMessage(error, "Your work couldn't be saved."), final: error.code === "22023" || error.code === "P0002" };
  return { ok: true, rev: data as number };
}

/** Saves what's on screen and hands it in. Work that's too late to save is handed in as it was saved last. */
export async function handInWork(slug: string, submissionId: string, work: unknown, rev: number): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug);
  const saved = work === null ? null : await saveWork(slug, submissionId, work, rev);
  const supabase = await createClient();
  if (saved && !saved.ok) {
    const { data } = await supabase.from("submissions").select("deadline_at, status").eq("agency_id", agency.id).eq("id", isUuid(submissionId) ? submissionId : "00000000-0000-0000-0000-000000000000").maybeSingle();
    const late = data?.deadline_at && new Date(data.deadline_at).getTime() < Date.now();
    if (!late || data?.status !== "in_progress") return saved;
  }
  const { error } = await supabase.rpc("hand_in_submission", { p_submission_id: submissionId });
  if (error) return { ok: false, message: dbErrorMessage(error, "Your work couldn't be handed in. Try again.") };
  const { results } = await getSubmission(agency.id, submissionId);
  // Results that are shown right away are scored by the page that shows them, so the trainee sees it happen.
  if (results === "after_review") {
    after(async () => {
      try {
        await scoreSubmission({ supabase, agency, userId: user.id }, submissionId);
      } catch (error) {
        console.error("Couldn't score a submission", error);
      }
    });
  }
  refresh(slug);
  return { ok: true };
}

/** Scores an attempt the signed-in user may see the results of: their own, or their trainee's. */
export async function scoreWorkNow(slug: string, submissionId: string, again = false): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug);
  if (!isUuid(submissionId)) return RELOAD;
  const submission = await getSubmission(agency.id, submissionId);
  const own = submission.user_id === user.id;
  if (own && (again || submission.results !== "immediate")) return { ok: false, message: "Your FTO or an admin has to do that." };
  try {
    await scoreSubmission({ supabase: await createClient(), agency, userId: user.id }, submissionId, { again });
  } catch (error) {
    console.error("Couldn't score a submission", error);
    return { ok: false, message: "It couldn't be scored this time. Try again." };
  }
  refresh(slug);
  return { ok: true, message: "Scored." };
}

export async function loadTestForm(slug: string, submissionId: string, formId: string, versionId: string): Promise<LessonForm | null> {
  const { agency, user } = await requireMembership(slug);
  if (![submissionId, formId, versionId].every(isUuid)) return null;
  const submission = await getSubmission(agency.id, submissionId);
  return submission.user_id === user.id && submission.status === "in_progress" ? loadWorkForm(agency.id, formId, versionId, submission.library_open) : null;
}

// ---------------------------------------------------------------------------------------------
// Results, as staff
// ---------------------------------------------------------------------------------------------
export async function releaseResults(slug: string, submissionId: string, release: boolean): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, STAFF);
  if (!isUuid(submissionId)) return RELOAD;
  const supabase = await createClient();
  const { error } = await supabase.rpc("release_results", { p_submission_id: submissionId, p_release: release });
  if (error) return { ok: false, message: dbErrorMessage(error, "That didn't work. Try again.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: release ? "results.shown" : "results.hidden", targetType: "submission", targetId: submissionId });
  refresh(slug);
  return { ok: true, message: release ? "The trainee can see these results now." : "The results are hidden from the trainee again." };
}

/** Hands in work whose time ran out before the trainee did. */
export async function collectWork(slug: string, submissionId: string): Promise<ActionState> {
  await requireMembership(slug, STAFF);
  if (!isUuid(submissionId)) return RELOAD;
  const result = await handInWork(slug, submissionId, null, 0);
  return result.ok ? { ok: true, message: "Handed in as it was saved. It's being scored now." } : result;
}

// ---------------------------------------------------------------------------------------------
// Assignments
// ---------------------------------------------------------------------------------------------
const when = z.iso.datetime({ offset: true }).nullable();
const assignment = z
  .object({
    title: z.string().trim().min(1, "Name the assignment.").max(160),
    instructions: z.string().trim().max(4_000, "Keep the instructions under 4,000 characters."),
    forms_mode: z.enum(["shown", "identify"]),
    library_open: z.boolean(),
    tutor_allowed: z.boolean(),
    time_limit_minutes: z.number().int().min(5, "A time limit has to be at least 5 minutes.").max(600, "A time limit can be at most 10 hours.").nullable(),
    max_attempts: z.number().int().min(1).max(20).nullable(),
    results: z.enum(["immediate", "after_review"]),
    lessons_first: z.boolean(),
    opens_at: when,
    due_at: when,
    moduleIds: z.array(z.uuid()).max(100),
    lessonIds: z.array(z.uuid()).max(300),
    scenarioIds: z.array(z.uuid()).max(300),
    /** Categories whose new scenarios join the assignment as they're published. */
    categoryIds: z.array(z.uuid()).max(100),
    traineeIds: z.array(z.uuid()).min(1, "Choose who it's for.").max(1_000),
  })
  .refine((a) => a.moduleIds.length + a.lessonIds.length + a.scenarioIds.length + a.categoryIds.length > 0, "Choose what to assign.")
  .refine((a) => !a.opens_at || !a.due_at || new Date(a.due_at) > new Date(a.opens_at), "It has to be due after it opens.");
export type AssignmentInput = z.input<typeof assignment>;

export async function saveAssignment(slug: string, id: string | null, input: AssignmentInput): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, STAFF);
  const parsed = assignment.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  if (id !== null && !isUuid(id)) return RELOAD;
  const { moduleIds, lessonIds, scenarioIds, categoryIds, traineeIds, ...details } = parsed.data;
  const items = [...moduleIds.map((module_id) => ({ module_id })), ...lessonIds.map((lesson_id) => ({ lesson_id })), ...scenarioIds.map((scenario_id) => ({ scenario_id }))];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_assignment", {
    p_assignment_id: id,
    p_agency_id: agency.id,
    // A closed book means no tutor either.
    p_details: { ...details, tutor_allowed: details.library_open && details.tutor_allowed },
    p_items: items.map((i, sort_order) => ({ ...i, sort_order })),
    p_category_ids: categoryIds,
    p_recipient_ids: [...new Set(traineeIds)],
  });
  if (error) return { ok: false, message: error.code === "42501" && error.message.includes("row-level") ? "You can only assign work to your own trainees." : dbErrorMessage(error, "The assignment couldn't be saved.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: id ? "assignment.changed" : "assignment.created", targetType: "assignment", targetId: data as string, details: { title: details.title, trainees: traineeIds.length, scenarios: scenarioIds.length } });
  refresh(slug);
  redirect(`/a/${slug}/test/assignments/${data}`);
}

export async function setAssignmentArchived(slug: string, id: string, archived: boolean): Promise<ActionState> {
  const { agency } = await requireMembership(slug, STAFF);
  if (!isUuid(id)) return RELOAD;
  const supabase = await createClient();
  const { data, error } = await supabase.from("assignments").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id).eq("agency_id", agency.id).select("id");
  if (error || !data?.length) return { ok: false, message: error ? dbErrorMessage(error, "Couldn't change the assignment.") : "Only an admin or whoever made this assignment can change it." };
  refresh(slug);
  return { ok: true, message: archived ? "Archived. Trainees don't see it any more, and their work is kept." : "Restored." };
}

export async function deleteAssignment(slug: string, id: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, STAFF);
  if (!isUuid(id)) return RELOAD;
  const supabase = await createClient();
  const { data, error } = await supabase.from("assignments").delete().eq("id", id).eq("agency_id", agency.id).select("title");
  if (error?.code === "23503") return { ok: false, message: "Trainees have already worked on this, so it can't be deleted. Archive it instead to keep their work." };
  if (error || !data?.length) return { ok: false, message: error ? dbErrorMessage(error, "Couldn't delete the assignment.") : "Only an admin or whoever made this assignment can delete it." };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "assignment.deleted", targetType: "assignment", targetId: id, details: { title: data[0].title } });
  refresh(slug);
  redirect(`/a/${slug}/test`);
}
