"use server";

import { checkBotId } from "botid/server";
import type { SubmitState } from "@/components/lesson/exercise-blocks";
import { AttemptError, submitAttempt } from "@/lib/learn/grading";
import { loadLessonLibrary } from "@/lib/learn/library";
import { getShared, sharingAgency } from "@/lib/share/content";
import { MAX_SHARED_WRITING_CHARS } from "@/lib/share/types";
import { recordShareEvent } from "@/lib/share/visitor";
import { createAdminClient } from "@/lib/supabase/admin";

// Anyone on the internet can call these. Each one starts by asking the database, as a signed-out visitor,
// whether the link opens that lesson.

const GONE = "This lesson isn't available any more.";

/** Counts a visit or a finished lesson. Never gets in the visitor's way. */
export async function trackShared(token: string, lessonId: string | null, kind: "view" | "lesson_complete"): Promise<void> {
  try {
    if ((kind !== "view" && kind !== "lesson_complete") || !(await getShared(token, lessonId ?? undefined))) return;
    await recordShareEvent(token, lessonId, kind);
  } catch (error) {
    console.error("Couldn't count a visit", error);
  }
}

/** True for a person, as far as Vercel BotID can tell. When it can't be asked, AI feedback is withheld. */
async function looksHuman(): Promise<boolean> {
  try {
    return !(await checkBotId({ advancedOptions: { checkLevel: "basic" } })).isBot;
  } catch (error) {
    console.error("BotID check failed", error);
    return false;
  }
}

/** Checks one exercise. Nothing the visitor writes is kept. */
export async function submitShared(token: string, lessonId: string, blockId: string, input: unknown): Promise<SubmitState> {
  try {
    const shared = await getShared(token, lessonId);
    const lesson = shared?.lesson;
    const block = lesson?.blocks.find((b) => b.id === blockId);
    if (!shared || !lesson || !block) return { ok: false, message: GONE };
    const text = (input as { text?: unknown } | null)?.text;
    if (typeof text === "string" && text.length > MAX_SHARED_WRITING_CHARS) return { ok: false, message: "That's longer than this demo takes. Try a shorter answer." };

    const allowed = await recordShareEvent(token, lesson.id, "exercise");
    if (allowed === "gone") return { ok: false, message: GONE };
    if (allowed === "limit") return { ok: false, message: "There have been a lot of answers from your network today. Try again tomorrow." };

    const agency = await sharingAgency(token);
    const db = createAdminClient();
    const form = block.type === "form_practice" ? (await loadLessonLibrary(agency.id, [block], db)).forms[block.formVersionId] : undefined;
    const result = await submitAttempt(
      {
        supabase: db,
        agency,
        userId: null,
        feature: "share_feedback",
        mayAsk: async () => {
          if (!shared.practice_ai) return "This is a demo without AI feedback. Compare your answer with the model answer.";
          if (!(await looksHuman())) return "AI feedback isn't available right now. Compare your answer with the model answer.";
          const may = await recordShareEvent(token, lesson.id, "practice_ai");
          if (may === "limit") return "You've used today's AI feedback for this demo. Compare your answer with the model answer.";
          return may === "ok" ? null : "AI feedback isn't available right now. Compare your answer with the model answer.";
        },
      },
      { id: lesson.version_id, lesson_id: lesson.id, blocks: lesson.blocks },
      blockId,
      form,
      input,
      { recordFor: null },
    );
    return { ok: true, ...result };
  } catch (error) {
    if (error instanceof AttemptError) return { ok: false, message: error.message };
    console.error("A shared exercise couldn't be checked", error);
    return { ok: false, message: "Your answer couldn't be checked. Try again." };
  }
}
