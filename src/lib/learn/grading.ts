import "server-only";
import { z } from "zod";
import { gradeField, totalGrades, type FieldGrade } from "@/lib/forms/grade-field";
import { createAdminClient } from "@/lib/supabase/admin";
import type { createClient } from "@/lib/supabase/server";
import type { Agency } from "@/lib/types";
import { isInteractive, requiredBlocks, type Block, type LessonKeys } from "./blocks";
import { CoachUnavailable, coachFormText, coachWriting } from "./coach";
import { gradeKnowledge } from "./grade";
import { MAX_WRITING_CHARS } from "./limits";
import type { AttemptResult, LessonForm, LessonVersion, WritingFeedback } from "./types";

// Checks what a member hands in against the lesson's answers, which only the server can read, and
// records the result. Callers must first have loaded the version as the member (so row-level security
// has confirmed they may see it) and pass that version in.

type Db = Awaited<ReturnType<typeof createClient>>;
type Member = { supabase: Db; agency: Agency; userId: string };

/** A problem with what was handed in, with a message for the member. */
export class AttemptError extends Error {
  readonly name = "AttemptError";
}

async function readKeys(agencyId: string, versionId: string): Promise<LessonKeys> {
  const { data, error } = await createAdminClient().from("lesson_keys").select("keys").eq("agency_id", agencyId).eq("version_id", versionId).maybeSingle();
  if (error) throw new Error(`Couldn't read the lesson's answers: ${error.message}`);
  return (data?.keys ?? {}) as LessonKeys;
}

const writing = z.object({ text: z.string().trim().min(1, "Write your answer first.").max(MAX_WRITING_CHARS, "That's longer than this exercise takes.") });
const responses = {
  knowledge_check: z.object({ answers: z.record(z.string().max(40), z.array(z.string().max(40)).max(10)) }),
  practice: writing,
  fix_it: writing,
  form_practice: z.object({ values: z.record(z.string().max(63), z.union([z.string().max(10_000), z.boolean()])) }),
};

function read<T extends z.ZodType>(schema: T, response: unknown): z.infer<T> {
  const parsed = schema.safeParse(response);
  if (!parsed.success) throw new AttemptError(parsed.error.issues[0]?.message ?? "That couldn't be read. Try again.");
  return parsed.data;
}

type Graded = { response: unknown; result: AttemptResult; score: number; max: number; passed: boolean };

async function withFeedback(get: () => Promise<NonNullable<WritingFeedback>>): Promise<{ feedback: WritingFeedback; notice: string | null }> {
  try {
    return { feedback: await get(), notice: null };
  } catch (error) {
    if (error instanceof CoachUnavailable) return { feedback: null, notice: error.message };
    throw error;
  }
}

const points = (feedback: WritingFeedback) => (feedback?.items ?? []).reduce((n, i) => n + (i.met === "yes" ? 1 : i.met === "partly" ? 0.5 : 0), 0);

async function grade(member: Member, block: Block, keys: LessonKeys, form: LessonForm | undefined, input: unknown): Promise<Graded> {
  const key = keys[block.id];
  switch (block.type) {
    case "knowledge_check": {
      const response = read(responses.knowledge_check, input);
      if (key?.type !== "knowledge_check") throw new AttemptError("This knowledge check has no answers yet.");
      const result = gradeKnowledge(block, key, response.answers);
      return { response, result: { type: "knowledge_check", result }, score: result.score, max: result.max, passed: result.score === result.max };
    }
    case "practice": {
      const response = read(responses.practice, input);
      if (key?.type !== "practice") throw new AttemptError("This exercise isn't finished yet.");
      const criteria = key.criteria.filter((c) => c.text.trim());
      const { feedback, notice } = await withFeedback(() =>
        coachWriting(member, { title: block.title, instructions: block.instructions, facts: block.facts, criteria, modelAnswer: key.modelAnswer, answer: response.text }),
      );
      return { response, result: { type: "practice", feedback, notice, key }, score: points(feedback), max: feedback?.items.length ?? 0, passed: true };
    }
    case "fix_it": {
      const response = read(responses.fix_it, input);
      if (key?.type !== "fix_it") throw new AttemptError("This exercise isn't finished yet.");
      const { feedback, notice } = await withFeedback(() =>
        coachWriting(member, {
          title: block.title,
          instructions: block.instructions || "Correct the problems in the report.",
          facts: block.facts,
          original: block.flawed,
          criteria: key.issues.map((i) => ({ id: i.id, text: `Fixed this problem: ${i.problem}${i.quote ? ` (in "${i.quote}")` : ""}${i.fix ? ` Good fix: ${i.fix}` : ""}` })),
          modelAnswer: key.corrected,
          answer: response.text,
        }),
      );
      return { response, result: { type: "fix_it", feedback, notice, key }, score: points(feedback), max: feedback?.items.length ?? 0, passed: true };
    }
    case "form_practice": {
      const response = read(responses.form_practice, input);
      if (key?.type !== "form_practice" || !form) throw new AttemptError("This form isn't available right now.");
      const byKey = new Map(form.fields.map((f) => [f.key, f]));
      const graded = key.fields.flatMap((k) => {
        const field = byKey.get(k.fieldKey);
        return field ? [{ field, key: k, grade: gradeField(field, k, response.values[k.fieldKey]) }] : [];
      });
      const toReview = graded.filter((g) => g.grade.status === "review");
      const comments: Record<string, string> = {};
      let notice: string | null = null;
      if (toReview.length) {
        try {
          const verdicts = await coachFormText(member, {
            form: form.name,
            facts: block.facts,
            fields: toReview.map((g) => ({
              key: g.field.key,
              label: g.field.label,
              guidance: g.field.guidance,
              expected: g.key.expected.join(" / "),
              explanation: g.key.explanation,
              answer: String(response.values[g.field.key] ?? ""),
            })),
          });
          for (const g of toReview) {
            const v = verdicts[g.field.key];
            if (!v) continue;
            comments[g.field.key] = v.comment;
            const score = v.met === "yes" ? g.grade.max : v.met === "partly" ? g.grade.max / 2 : 0;
            g.grade = { ...g.grade, status: v.met === "yes" ? "correct" : v.met === "partly" ? "partial" : "incorrect", score };
          }
        } catch (error) {
          if (!(error instanceof CoachUnavailable)) throw error;
          notice = "Some written answers couldn't be checked, so compare them with the expected ones yourself.";
        }
      }
      const grades: FieldGrade[] = graded.map((g) => g.grade);
      const total = totalGrades(grades);
      return {
        response,
        result: { type: "form_practice", grades, comments, notice, fields: key.fields, score: total.score, max: total.max },
        score: total.score,
        max: total.max,
        passed: true,
      };
    }
    default:
      throw new AttemptError("There's nothing to hand in here.");
  }
}

/**
 * Grades one block. A member's own work is recorded; staff trying out a lesson in the studio isn't.
 * The answers only leave the server as part of the result, after something has been handed in.
 */
export async function submitAttempt(
  member: Member,
  version: LessonVersion,
  blockId: string,
  form: LessonForm | undefined,
  input: unknown,
  { record }: { record: boolean },
): Promise<{ result: AttemptResult; passed: boolean }> {
  const block = version.blocks.find((b) => b.id === blockId);
  if (!block || !isInteractive(block.type)) throw new AttemptError("That exercise isn't in this lesson any more. Reload the page.");
  const graded = await grade(member, block, await readKeys(member.agency.id, version.id), form, input);
  if (record) {
    const { error } = await createAdminClient()
      .from("lesson_attempts")
      .insert({
        agency_id: member.agency.id,
        user_id: member.userId,
        lesson_id: version.lesson_id,
        version_id: version.id,
        block_id: block.id,
        block_type: block.type,
        response: graded.response,
        result: graded.result,
        score: graded.score,
        max_score: graded.max,
        passed: graded.passed,
      });
    if (error) throw new Error(`Couldn't save the attempt: ${error.message}`);
  }
  return { result: graded.result, passed: graded.passed };
}

/** Marks a lesson finished once every exercise in its published version has been passed. */
export async function completeLesson(member: Member, version: LessonVersion, passed: ReadonlySet<string>): Promise<void> {
  if (version.status !== "published") throw new AttemptError("Only a published lesson can be finished.");
  const left = requiredBlocks(version.blocks).filter((b) => !passed.has(b.id));
  if (left.length) throw new AttemptError(`There ${left.length === 1 ? "is 1 exercise" : `are ${left.length} exercises`} left to do.`);
  const { error } = await createAdminClient()
    .from("lesson_progress")
    .upsert(
      { agency_id: member.agency.id, user_id: member.userId, lesson_id: version.lesson_id, version_id: version.id },
      { onConflict: "user_id,lesson_id", ignoreDuplicates: true },
    );
  if (error) throw new Error(`Couldn't save progress: ${error.message}`);
}
