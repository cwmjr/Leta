"use server";

import { revalidatePath } from "next/cache";
import type { SubmitState } from "@/components/lesson/exercise-blocks";
import { AttemptError, completeLesson, submitAttempt } from "@/lib/learn/grading";
import { loadLessonLibrary } from "@/lib/learn/library";
import { getVersion, isUuid, lessonAttempts, memberModules } from "@/lib/learn/store";
import type { LessonVersion } from "@/lib/learn/types";
import { createClient } from "@/lib/supabase/server";
import { requireMembership, type AgencyContext } from "@/lib/tenant/guards";
import type { ActionState } from "@/lib/types";

/** The published lesson a member is working on, if it's open to them. Throws an AttemptError if not. */
async function openLesson({ agency, user, membership }: AgencyContext, versionId: string): Promise<LessonVersion> {
  const version = isUuid(versionId) ? await getVersion(agency.id, versionId) : null;
  if (!version || version.status === "draft") throw new AttemptError("This lesson isn't available any more.");
  const { modules } = await memberModules(agency.id, user.id);
  const entry = modules.find((m) => m.lessons.some((l) => l.id === version.lesson_id));
  if (!entry) throw new AttemptError("This lesson isn't available any more.");
  if (entry.lessons.find((l) => l.id === version.lesson_id)?.current_version_id !== version.id) {
    throw new AttemptError("This lesson was updated while you were working on it. Reload the page to get the new version.");
  }
  if (membership.role === "trainee" && entry.waitingFor.length) throw new AttemptError(`Finish ${entry.waitingFor.map((m) => m.title).join(" and ")} first.`);
  return version;
}

const failure = (error: unknown, fallback: string): ActionState => {
  if (error instanceof AttemptError) return { ok: false, message: error.message };
  console.error(fallback, error);
  return { ok: false, message: `${fallback} Try again.` };
};

/** Checks one exercise and records it. */
export async function submitBlock(slug: string, versionId: string, blockId: string, input: unknown): Promise<SubmitState> {
  const ctx = await requireMembership(slug);
  try {
    const version = await openLesson(ctx, versionId);
    const block = version.blocks.find((b) => b.id === blockId);
    const form = block?.type === "form_practice" ? (await loadLessonLibrary(ctx.agency.id, [block])).forms[block.formVersionId] : undefined;
    const member = { supabase: await createClient(), agency: ctx.agency, userId: ctx.user.id };
    return { ok: true, ...(await submitAttempt(member, version, blockId, form, input, { record: true })) };
  } catch (error) {
    return failure(error, "Your answer couldn't be checked.");
  }
}

export async function finishLesson(slug: string, versionId: string): Promise<ActionState> {
  const ctx = await requireMembership(slug);
  try {
    const version = await openLesson(ctx, versionId);
    const { passed } = await lessonAttempts(ctx.agency.id, ctx.user.id, version.lesson_id);
    await completeLesson({ supabase: await createClient(), agency: ctx.agency, userId: ctx.user.id }, version, passed);
  } catch (error) {
    return failure(error, "Your progress couldn't be saved.");
  }
  revalidatePath(`/a/${slug}/learn`, "layout");
  return { ok: true };
}
