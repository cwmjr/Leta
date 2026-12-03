// Scores knowledge checks. Pure, so it can be unit-tested.

import type { BlockOf, KeyOf } from "./blocks";

/** Choice ids by question id. For ordering questions, in the order given. */
export type KnowledgeResponse = Record<string, string[]>;

export type QuestionResult = { correct: boolean; correctIds: string[]; explanation: string };
export type KnowledgeResult = { questions: Record<string, QuestionResult>; score: number; max: number };

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Scores every question. The right answer and explanation are included for each one: this only runs
 * on the server, after the trainee has answered.
 */
export function gradeKnowledge(block: BlockOf<"knowledge_check">, key: KeyOf<"knowledge_check">, response: KnowledgeResponse): KnowledgeResult {
  const questions: Record<string, QuestionResult> = {};
  let score = 0;
  for (const q of block.questions) {
    const answer = key.answers[q.id];
    const valid = new Set(q.choices.map((c) => c.id));
    const given = [...new Set((response[q.id] ?? []).filter((c) => valid.has(c)))];
    const correctIds = (answer?.correct ?? []).filter((c) => valid.has(c));
    const correct = correctIds.length > 0 && (q.kind === "order" ? sameOrder(given, correctIds) : sameSet(given, correctIds));
    if (correct) score++;
    questions[q.id] = { correct, correctIds, explanation: answer?.explanation ?? "" };
  }
  return { questions, score, max: block.questions.length };
}
