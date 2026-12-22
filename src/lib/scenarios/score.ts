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
import { readOver } from "./read-over";
import { carryOver, type Names } from "./review";
import { getGrade, getSubmission, listHandedIn, listScores } from "./store";
import type { FormsMode, NewComment, ScoreRow, TaskFeedback } from "./types";
import { responseOf, writtenAnswer, type Work } from "./work";
import { loadScenario, scenarioLibrary } from "./workspace";

// Scores handed-in work. What can be checked against the answers is; free text on forms goes to AI. Other
// writing goes to AI too when results are shown right away. Otherwise AI only suggests: it waits for a person.

export type Scoring = { supabase: Db; agency: Agency; userId: string };
export type Scored = { scores: ScoreRow[]; percent: number | null; waiting: number; feedback: TaskFeedback; /** For the reviewer to keep or drop. */ comments: NewComment[] };

/** What the forms, statutes and cases in the work are called. They can be ones the answers don't have. */
export async function workNames(agencyId: string, work: Work, library: LessonLibrary): Promise<Names & { overruled: Set<string> }> {
  const laws: Record<string, string> = Object.fromEntries(Object.values(library.laws).map((l) => [l.id, `${l.citation} ${l.heading}`.trim()]));
  const cases: Record<string, string> = Object.fromEntries(Object.values(library.cases).map((c) => [c.id, c.name]));
  const overruled = new Set(Object.values(library.cases).filter((c) => c.treatment === "overruled").map((c) => c.id));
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
    for (const c of (data ?? []).filter(ours)) {
      cases[c.id] = [c.name, caseCitation(c)].filter(Boolean).join(", ");
      if ((c.treatment as CaseTreatment) === "overruled") overruled.add(c.id);
    }
  }
  const forms = Object.fromEntries(Object.values(library.forms).map((f) => [f.formId, { name: f.name, cells: Object.fromEntries(f.fields.map((x) => [x.key, x.label])) }]));
  return { forms, laws, cases, overruled };
}

const share = { yes: 1, partly: 0.5, no: 0 } as const;

const pointsFor = (r: ScoreRow, v: Verdict) => Math.round(r.max_score * share[v.met] * 100) / 100;

/** Gives a waiting row the score that goes with AI's verdict. */
const judged = (r: ScoreRow, v: Verdict): ScoreRow => ({
  ...r,
  status: v.met === "yes" ? "correct" : v.met === "partly" ? "partial" : "incorrect",
  score: pointsFor(r, v),
  scored_by: "ai",
  note: v.comment || r.note,
});

/** Leaves it waiting, with AI's verdict next to it. */
const suggested = (r: ScoreRow, v: Verdict): ScoreRow => ({ ...r, suggested_score: pointsFor(r, v), suggested_note: v.comment, suggested_by: "ai" });

const join = (task: TaskOf<"report">, sections: Record<string, string>) => task.sections.map((s) => `${s.title}\n${sections[s.id]?.trim() || "(left empty)"}`).join("\n\n");

type ScoreOptions = {
  formsMode: FormsMode;
  /** Whether AI's verdicts on the report and the explanations count, or a person decides. */
  written: "score" | "suggest";
  /** Counts against what a trainee may ask AI in a day. */
  limited: boolean;
  /** The hand-in before this one. What the trainee didn't change keeps the score a person gave it. */
  previous?: { work: Work; scores: ScoreRow[] } | null;
};

/** Scores work without storing anything. */
export async function scoreWork(ctx: Scoring, scenario: Scenario, work: Work, opts: ScoreOptions): Promise<Scored> {
  const { agency } = ctx;
  const { tasks } = scenario.content;
  const final = opts.written === "score";
  const library = await scenarioLibrary(agency.id, scenario, work, createAdminClient() as unknown as Db);
  const names = await workNames(agency.id, work, library);
  let scores = gradeWork(scenario, work, { forms: library.forms, formsMode: opts.formsMode, laws: names.laws, cases: Object.fromEntries(Object.entries(names.cases).map(([id, name]) => [id, { name, overruled: names.overruled.has(id) }])) });
  if (opts.previous) scores = carryOver(tasks, opts.previous, { work, scores });
  const feedback: TaskFeedback = {};
  const facts = factTexts(scenario).map((t) => `${t.label[0].toUpperCase()}${t.label.slice(1)}:\n${t.text}`).join("\n\n");
  const coaching: Coaching = {
    ...ctx,
    feature: opts.limited ? "practice_scoring" : "test_scoring",
    mayAsk: async () => (opts.limited && (await usesInPastDay(ctx.userId, "practice_scoring")) >= COACH_DAILY_LIMIT ? `Your work has been scored ${COACH_DAILY_LIMIT} times in the past 24 hours, which is the limit.` : null),
  };
  const waiting = (taskId: string) => scores.filter((s) => s.task_id === taskId && s.status === "review");

  /** Cells the agency marked for a person stay with a person, unless results come right away. */
  const forPerson = new Set<ScoreRow>();
  const jobs = tasks.flatMap((task): (() => Promise<Map<ScoreRow, Verdict>>)[] => {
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
          if (!field || !answer) return [];
          if (field.grading_method === "manual") forPerson.add(r);
          return [{ row: r, field, answer }];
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
    for (const r of rows) forPerson.add(r);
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
  const orNothing = <T,>(job: Promise<T>, nothing: T) =>
    job.catch((error: unknown) => {
      if (!(error instanceof CoachUnavailable)) console.error("Automatic scoring failed", error);
      return nothing;
    });
  const [results, comments] = await Promise.all([
    Promise.all(jobs.map((job) => orNothing(job(), new Map<ScoreRow, Verdict>()))),
    final ? [] : orNothing(readOver(coaching, { scenario, facts, work, names }), []),
  ]);
  const verdicts = new Map(results.flatMap((r) => [...r]));
  scores = scores.map((s) => {
    const v = verdicts.get(s);
    return v ? (final || !forPerson.has(s) ? judged(s, v) : suggested(s, v)) : s;
  });
  const { percent, waiting: left } = summarize(tasks, scores);
  return { scores, percent, waiting: left, feedback, comments };
}

/**
 * Scores an attempt that's been handed in and stores the result. The submission is read as the signed-in
 * user, so they have to be its owner or supervise them. Does nothing when it's been scored, unless `again`.
 */
export async function scoreSubmission(ctx: Scoring, submissionId: string, { again = false }: { again?: boolean } = {}): Promise<void> {
  const submission = await getSubmission(ctx.agency.id, submissionId);
  const [handedIn, before] = submission.status === "submitted" ? await listHandedIn(ctx.agency.id, submissionId) : [];
  if (!handedIn) return;
  if (!again && (await getGrade(ctx.agency.id, handedIn.id))) return;
  const immediate = submission.results === "immediate";
  const [scenario, scoresBefore] = await Promise.all([
    loadScenario(ctx.agency.id, submission.version_id),
    // The trainee who hands in again can't read their earlier scores, so the server does.
    before ? listScores(ctx.agency.id, before.id, createAdminClient() as unknown as Db) : [],
  ]);
  const scored = await scoreWork(ctx, scenario, handedIn.work, {
    formsMode: submission.forms_mode,
    written: immediate ? "score" : "suggest",
    limited: immediate,
    previous: before && { work: before.work, scores: scoresBefore },
  });
  const { error } = await createAdminClient().rpc("save_submission_scores", {
    p_submission_version_id: handedIn.id,
    p_scores: scored.scores,
    p_feedback: scored.feedback,
    p_comments: scored.comments,
  });
  if (error) throw new Error(`Couldn't save the scores: ${error.message}`);
}
