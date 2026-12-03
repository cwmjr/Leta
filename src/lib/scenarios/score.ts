import "server-only";
import { usesInPastDay } from "@/lib/ai/usage";
import type { Db } from "@/lib/law/owner";
import { caseCitation, type CaseTreatment } from "@/lib/law/types";
import { CoachUnavailable, coachAnswers, coachFormText, coachWriting, type Coaching, type Verdict } from "@/lib/learn/coach";
import { COACH_DAILY_LIMIT } from "@/lib/learn/limits";
import type { LessonLibrary } from "@/lib/learn/types";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Agency } from "@/lib/types";
import { factTexts, keyOf, type Scenario, type TaskOf } from "./content";
import { gradeWork, summarize } from "./grade";
import { getGrade, getHandedIn, getSubmission } from "./store";
import type { FormsMode, ScoreRow, TaskFeedback } from "./types";
import { responseOf, writtenAnswer, type Work } from "./work";
import { loadScenario, scenarioLibrary } from "./workspace";

// Scores handed-in work. What can be checked against the answers is; free text on forms goes to AI. Other
// writing goes to AI too when results are shown right away. Otherwise it waits for a person.

export type Scoring = { supabase: Db; agency: Agency; userId: string };
export type Scored = { scores: ScoreRow[]; percent: number | null; waiting: number; feedback: TaskFeedback };

/** What the statutes and cases a trainee chose are called. They can be ones the answers don't have. */
async function names(agencyId: string, scenario: Scenario, work: Work, library: LessonLibrary) {
  const laws: Record<string, string> = Object.fromEntries(Object.values(library.laws).map((l) => [l.id, `${l.citation} ${l.heading}`.trim()]));
  const cases: Record<string, { name: string; overruled: boolean }> = Object.fromEntries(Object.values(library.cases).map((c) => [c.id, { name: c.name, overruled: c.treatment === "overruled" }]));
  const chosen = Object.values(work.tasks).flatMap((r) => (r.type === "legal" ? [r] : []));
  const uuid = /^[0-9a-f-]{36}$/i;
  const otherLaws = chosen.flatMap((r) => r.offenses.map((o) => o.sectionId)).filter((id) => uuid.test(id) && !laws[id]);
  const otherCases = chosen.flatMap((r) => r.cases.map((c) => c.caseId)).filter((id) => uuid.test(id) && !cases[id]);
  const admin = createAdminClient();
  const ours = (r: { agency_id: string | null }) => r.agency_id === null || r.agency_id === agencyId;
  if (otherLaws.length) {
    const { data } = await admin.from("law_sections").select("id, agency_id, citation, heading").in("id", otherLaws);
    for (const l of (data ?? []).filter(ours)) laws[l.id] = `${l.citation} ${l.heading}`.trim();
  }
  if (otherCases.length) {
    const { data } = await admin.from("case_law").select("id, agency_id, name, citation, decided_on, treatment").in("id", otherCases);
    for (const c of (data ?? []).filter(ours)) cases[c.id] = { name: [c.name, caseCitation(c)].filter(Boolean).join(", "), overruled: (c.treatment as CaseTreatment) === "overruled" };
  }
  return { laws, cases };
}

const share = { yes: 1, partly: 0.5, no: 0 } as const;

/** Gives a waiting row the score that goes with AI's verdict. */
const judged = (r: ScoreRow, v: Verdict): ScoreRow => ({
  ...r,
  status: v.met === "yes" ? "correct" : v.met === "partly" ? "partial" : "incorrect",
  score: Math.round(Number(r.max_score) * share[v.met] * 100) / 100,
  scored_by: "ai",
  note: v.comment || r.note,
});

const join = (task: TaskOf<"report">, sections: Record<string, string>) => task.sections.map((s) => `${s.title}\n${sections[s.id]?.trim() || "(left empty)"}`).join("\n\n");

/** Scores work without storing anything. `coach`: AI also reads the report and the explanations. */
export async function scoreWork(ctx: Scoring, scenario: Scenario, work: Work, opts: { formsMode: FormsMode; coach: boolean; limited: boolean }): Promise<Scored> {
  const { agency } = ctx;
  const library = await scenarioLibrary(agency.id, scenario, work, createAdminClient() as unknown as Db);
  let scores = gradeWork(scenario, work, { forms: library.forms, formsMode: opts.formsMode, ...(await names(agency.id, scenario, work, library)) });
  const feedback: TaskFeedback = {};
  const facts = factTexts(scenario).map((t) => `${t.label[0].toUpperCase()}${t.label.slice(1)}:\n${t.text}`).join("\n\n");
  const coaching: Coaching = {
    ...ctx,
    feature: opts.coach ? "practice_scoring" : "test_scoring",
    mayAsk: async () => (opts.limited && (await usesInPastDay(ctx.userId, "practice_scoring")) >= COACH_DAILY_LIMIT ? `AI has read your work ${COACH_DAILY_LIMIT} times in the past 24 hours, which is the limit.` : null),
  };
  const waiting = (taskId: string) => scores.filter((s) => s.task_id === taskId && s.status === "review");

  const jobs = scenario.content.tasks.flatMap((task): (() => Promise<Map<ScoreRow, Verdict>>)[] => {
    const rows = waiting(task.id);
    if (!rows.length) return [];
    if (task.type === "forms") {
      const key = keyOf(scenario.keys, task);
      const response = responseOf(work, task);
      return key.forms.map((k) => async () => {
        const form = library.forms[k.formVersionId];
        const done = response.forms.find((f) => f.formId === k.formId);
        const cells = rows.flatMap((r) => {
          const fieldKey = r.item.startsWith(`form:${k.formId}:`) ? r.item.slice(`form:${k.formId}:`.length) : null;
          const field = form?.fields.find((f) => f.key === fieldKey);
          const answer = k.fields.find((f) => f.fieldKey === fieldKey);
          // Cells the agency marked for a person stay with a person, unless results come right away.
          return field && answer && (field.grading_method !== "manual" || opts.coach) ? [{ row: r, field, answer }] : [];
        });
        if (!form || !done || !cells.length) return new Map();
        const verdicts = await coachFormText(coaching, {
          form: form.name,
          facts,
          fields: cells.map((c) => ({ key: c.field.key, label: c.field.label, guidance: c.field.guidance, expected: c.answer.expected.join(" / "), explanation: c.answer.explanation, answer: String(done.values[c.field.key] ?? "") })),
        });
        return new Map(cells.flatMap((c) => (verdicts[c.field.key] ? [[c.row, verdicts[c.field.key]] as const] : [])));
      });
    }
    if (!opts.coach) return [];
    if (task.type === "report") {
      const key = keyOf(scenario.keys, task);
      return [
        async () => {
          const criteria = rows.map((r) => {
            const c = task.criteria.find((x) => `criterion:${x.id}` === r.item)!;
            return { id: r.item, text: [c.title, c.description, key.lookFor[c.id] && `For full marks here: ${key.lookFor[c.id]}`].filter(Boolean).join(". ") };
          });
          const result = await coachWriting(coaching, {
            title: task.title || "Report",
            instructions: task.instructions || "Write the report for this call.",
            facts,
            criteria,
            modelAnswer: join(task, key.model),
            answer: join(task, responseOf(work, task).sections),
          });
          feedback[task.id] = { strength: result.strength, next: result.next };
          return new Map(rows.flatMap((r) => {
            const item = result.items.find((i) => i.id === r.item);
            return item ? [[r, { met: item.met, comment: item.comment }] as const] : [];
          }));
        },
      ];
    }
    return [
      async () => {
        const answers = rows.map((r) => ({ id: r.item, question: r.label, expected: r.note, answer: writtenAnswer(task, r.item, work) ?? "" }));
        const verdicts = await coachAnswers(coaching, { facts, answers });
        return new Map(rows.flatMap((r) => (verdicts[r.item] ? [[r, verdicts[r.item]] as const] : [])));
      },
    ];
  });

  // One that fails leaves its rows waiting for a person; the others still count.
  const results = await Promise.all(
    jobs.map((job) =>
      job().catch((error: unknown) => {
        if (!(error instanceof CoachUnavailable)) console.error("Scoring with AI failed", error);
        return new Map<ScoreRow, Verdict>();
      }),
    ),
  );
  const verdicts = new Map(results.flatMap((r) => [...r]));
  scores = scores.map((s) => {
    const v = verdicts.get(s);
    return v ? judged(s, v) : s;
  });
  const { percent, waiting: left } = summarize(scenario.content.tasks, scores);
  return { scores, percent, waiting: left, feedback };
}

/**
 * Scores an attempt that's been handed in and stores the result. The submission is read as the signed-in
 * user, so they have to be its owner or supervise them. Does nothing when it's been scored, unless `again`.
 */
export async function scoreSubmission(ctx: Scoring, submissionId: string, { again = false }: { again?: boolean } = {}): Promise<void> {
  const submission = await getSubmission(ctx.agency.id, submissionId);
  const handedIn = submission.status === "submitted" ? await getHandedIn(ctx.agency.id, submissionId) : null;
  if (!handedIn) return;
  if (!again && (await getGrade(ctx.agency.id, handedIn.id))) return;
  const immediate = submission.results === "immediate";
  const scenario = await loadScenario(ctx.agency.id, submission.version_id);
  const scored = await scoreWork(ctx, scenario, handedIn.work, { formsMode: submission.forms_mode, coach: immediate, limited: immediate });
  const { error } = await createAdminClient().rpc("save_submission_scores", {
    p_submission_version_id: handedIn.id,
    p_scores: scored.scores,
    p_percent: scored.percent,
    p_waiting: scored.waiting,
    p_feedback: scored.feedback,
  });
  if (error) throw new Error(`Couldn't save the scores: ${error.message}`);
}
