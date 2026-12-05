"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { isUuid } from "@/lib/learn/store";
import { noticeReviewBack } from "@/lib/notices/send";
import { COMMENT_CATEGORIES, type CommentCategory } from "@/lib/scenarios/review";
import { COMMENT_COLUMNS, listScores } from "@/lib/scenarios/store";
import type { NewComment, ReviewDecision, ScoreRow, SubmissionComment } from "@/lib/scenarios/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import type { ActionState, MemberRole } from "@/lib/types";
import { dbErrorMessage } from "@/lib/validation";

// Reviewing work. The database checks who may review whose, and that the work is the newest. These return what
// changed instead of reloading the page, so a video keeps playing and what's being typed stays.

const STAFF: MemberRole[] = ["admin", "fto"];
const RELOAD = { ok: false, message: "Reload the page and try again." } as const;

export type ScoresState = ActionState & { scores?: ScoreRow[] };
export type CommentState = ActionState & { comment?: SubmissionComment };

const scoreInput = z.object({
  taskId: z.string().min(1).max(40),
  item: z.string().min(1).max(200),
  score: z.number("Give a number.").min(0).max(1_000_000).nullable(),
  comment: z.string().max(4_000, "Keep the comment under 4,000 characters."),
});

/** Gives one thing a score. Null goes back to what it was before a person scored it. */
export async function scoreItem(slug: string, versionId: string, input: z.input<typeof scoreInput>): Promise<ScoresState> {
  const { agency } = await requireMembership(slug, STAFF);
  const parsed = scoreInput.safeParse(input);
  if (!parsed.success || !isUuid(versionId)) return { ok: false, message: parsed.error?.issues[0]?.message ?? RELOAD.message };
  const { taskId, item, score, comment } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("score_submission_item", { p_submission_version_id: versionId, p_task_id: taskId, p_item: item, p_score: score, p_comment: comment });
  if (error) return { ok: false, message: dbErrorMessage(error, "The score couldn't be saved. Try again.") };
  return { ok: true, scores: await listScores(agency.id, versionId) };
}

/** Takes AI's suggestions for what still waits in a task. */
export async function acceptSuggested(slug: string, versionId: string, taskId: string): Promise<ScoresState> {
  const { agency } = await requireMembership(slug, STAFF);
  if (!isUuid(versionId)) return RELOAD;
  const supabase = await createClient();
  const { error } = await supabase.rpc("accept_suggested_scores", { p_submission_version_id: versionId, p_task_id: taskId });
  if (error) return { ok: false, message: dbErrorMessage(error, "The scores couldn't be saved. Try again.") };
  return { ok: true, scores: await listScores(agency.id, versionId) };
}

const category = z.enum(Object.keys(COMMENT_CATEGORIES) as [CommentCategory, ...CommentCategory[]]);
const body = z.string().trim().min(1, "Write the comment first.").max(4_000, "Keep the comment under 4,000 characters.");
const commentInput = z.object({
  task_id: z.string().min(1).max(40),
  target: z.string().max(200),
  start_at: z.number().int().min(0).nullable(),
  end_at: z.number().int().min(1).nullable(),
  quote: z.string().max(4_000, "Choose a shorter passage."),
  category,
  body,
});

export async function addComment(slug: string, submissionId: string, versionId: string, input: NewComment): Promise<CommentState> {
  const { agency, user } = await requireMembership(slug, STAFF);
  const parsed = commentInput.safeParse(input);
  if (!parsed.success || !isUuid(submissionId) || !isUuid(versionId)) return { ok: false, message: parsed.error?.issues[0]?.message ?? RELOAD.message };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("submission_comments")
    .insert({ ...parsed.data, agency_id: agency.id, submission_id: submissionId, submission_version_id: versionId, created_by: user.id })
    .select(COMMENT_COLUMNS)
    .single();
  return error ? { ok: false, message: dbErrorMessage(error, "The comment couldn't be saved. Try again.") } : { ok: true, comment: data as SubmissionComment };
}

/** Changes a comment, or keeps one that AI suggested. Either way it's from whoever does this. */
export async function saveComment(slug: string, id: string, input: { category: CommentCategory; body: string }): Promise<CommentState> {
  const { agency, user } = await requireMembership(slug, STAFF);
  const parsed = commentInput.pick({ category: true, body: true }).safeParse(input);
  if (!parsed.success || !isUuid(id)) return { ok: false, message: parsed.error?.issues[0]?.message ?? RELOAD.message };
  const supabase = await createClient();
  const { data, error } = await supabase.from("submission_comments").update({ ...parsed.data, suggested: false, created_by: user.id }).eq("agency_id", agency.id).eq("id", id).select(COMMENT_COLUMNS).maybeSingle();
  if (error || !data) return { ok: false, message: error ? dbErrorMessage(error, "The comment couldn't be saved. Try again.") : "That comment is gone. Reload the page." };
  return { ok: true, comment: data as SubmissionComment };
}

export async function dropComment(slug: string, id: string): Promise<ActionState> {
  const { agency } = await requireMembership(slug, STAFF);
  if (!isUuid(id)) return RELOAD;
  const supabase = await createClient();
  const { error } = await supabase.from("submission_comments").delete().eq("agency_id", agency.id).eq("id", id);
  return error ? { ok: false, message: dbErrorMessage(error, "The comment couldn't be deleted. Try again.") } : { ok: true };
}

export async function addLesson(slug: string, submissionId: string, versionId: string, lessonId: string, reason: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, STAFF);
  if (![submissionId, versionId, lessonId].every(isUuid)) return RELOAD;
  const supabase = await createClient();
  const { error } = await supabase
    .from("submission_lessons")
    .insert({ agency_id: agency.id, submission_id: submissionId, submission_version_id: versionId, lesson_id: lessonId, reason: reason.slice(0, 400), added_by: user.id });
  // Added twice is added.
  return error && error.code !== "23505" ? { ok: false, message: dbErrorMessage(error, "The lesson couldn't be added. Try again.") } : { ok: true };
}

export async function dropLesson(slug: string, versionId: string, lessonId: string): Promise<ActionState> {
  const { agency } = await requireMembership(slug, STAFF);
  if (![versionId, lessonId].every(isUuid)) return RELOAD;
  const supabase = await createClient();
  const { error } = await supabase.from("submission_lessons").delete().eq("agency_id", agency.id).eq("submission_version_id", versionId).eq("lesson_id", lessonId);
  return error ? { ok: false, message: dbErrorMessage(error, "The lesson couldn't be taken off. Try again.") } : { ok: true };
}

const summaryInput = z.string().max(8_000, "Keep the summary under 8,000 characters.");

export async function saveSummary(slug: string, versionId: string, summary: string): Promise<ActionState> {
  await requireMembership(slug, STAFF);
  const parsed = summaryInput.safeParse(summary);
  if (!parsed.success || !isUuid(versionId)) return { ok: false, message: parsed.error?.issues[0]?.message ?? RELOAD.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_review_summary", { p_submission_version_id: versionId, p_summary: parsed.data });
  return error ? { ok: false, message: dbErrorMessage(error, "The summary couldn't be saved. Try again.") } : { ok: true };
}

/** Gives the work back for changes, or approves it and shows the trainee everything. */
export async function decideReview(slug: string, submissionId: string, versionId: string, decision: ReviewDecision, summary: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, STAFF);
  const parsed = summaryInput.safeParse(summary);
  if (!parsed.success || !isUuid(submissionId) || !isUuid(versionId)) return { ok: false, message: parsed.error?.issues[0]?.message ?? RELOAD.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_review", { p_submission_version_id: versionId, p_decision: decision, p_summary: parsed.data });
  if (error) return { ok: false, message: dbErrorMessage(error, "That didn't work. Try again.") };
  if (decision === "returned") {
    // Why a lesson was suggested names the statutes and forms that were missed, and they're still to be found.
    const cleared = await createAdminClient().from("submission_lessons").update({ reason: "" }).eq("agency_id", agency.id).eq("submission_version_id", versionId);
    if (cleared.error) console.error("Couldn't clear why lessons were suggested", cleared.error.message);
  }
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: decision === "returned" ? "work.returned" : "work.approved", targetType: "submission", targetId: submissionId });
  after(async () => {
    try {
      await noticeReviewBack(agency.id, submissionId, versionId, decision, user.id);
    } catch (e) {
      console.error("Couldn't email the trainee about their review", e);
    }
  });
  revalidatePath(`/a/${slug}`, "layout");
  return { ok: true, message: decision === "returned" ? "Sent back. The trainee can change it and hand it in again." : "Sent. The trainee can see the results and your comments." };
}

/** Takes an approval back, to change the review. */
export async function reopenReview(slug: string, submissionId: string, versionId: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, STAFF);
  if (!isUuid(submissionId) || !isUuid(versionId)) return RELOAD;
  const supabase = await createClient();
  const { error } = await supabase.rpc("reopen_review", { p_submission_version_id: versionId });
  if (error) return { ok: false, message: dbErrorMessage(error, "That didn't work. Try again.") };
  await recordAudit({ agencyId: agency.id, actorId: user.id, action: "work.reopened", targetType: "submission", targetId: submissionId });
  revalidatePath(`/a/${slug}`, "layout");
  return { ok: true, message: "Open again. The trainee can't see your review until you send it." };
}
