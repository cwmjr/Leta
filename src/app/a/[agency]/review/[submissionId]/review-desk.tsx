"use client";

import { splitQuestion, useConfirm } from "@/components/ui/confirm";
import { useEffect, useMemo, useState } from "react";
import { ArrowDownIcon, CheckIcon, Loader2Icon, PlusIcon, SendIcon, Undo2Icon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage } from "@/components/forms/form-message";
import { useSaving } from "@/components/scenario/comments";
import { ReviewProvider, type Desk, type ReviewInfo } from "@/components/scenario/review-context";
import { Results } from "@/components/scenario/results";
import type { LessonForm } from "@/lib/learn/types";
import type { Scenario } from "@/lib/scenarios/content";
import { summarize } from "@/lib/scenarios/grade";
import { suggestLessons, type TeachingLesson, type TestedObjective } from "@/lib/scenarios/remedy";
import type { ReviewDecision, ReviewLesson, ScoreRow, SubmissionComment, TaskFeedback } from "@/lib/scenarios/types";
import type { Work } from "@/lib/scenarios/work";
import { acceptSuggested, addComment, addLesson, decideReview, dropComment, dropLesson, saveComment, saveSummary, scoreItem } from "../actions";

type Props = {
  slug: string;
  submissionId: string;
  versionId: string;
  scenario: Scenario;
  work: Work;
  forms: Record<string, LessonForm>;
  scores: ScoreRow[];
  comments: SubmissionComment[];
  lessons: ReviewLesson[];
  summary: string;
  feedback: TaskFeedback;
  info: Omit<ReviewInfo, "desk" | "comments">;
  /** Whether it can go back for changes. Not once the trainee has seen the answers. */
  canReturn: boolean;
  /** What teaches the things this scenario tests, and every lesson there is to choose from. */
  teaching: { objectives: TestedObjective[]; lessons: TeachingLesson[] };
  allLessons: { id: string; title: string; module: string }[];
  /** What the law calls for, and the call itself. */
  children: React.ReactNode;
};

const SAVE_AFTER_MS = 1_500;

/** Scoring, commenting and deciding on work that was handed in. Everything is saved as it's done. */
export function ReviewDesk({ slug, submissionId, versionId, scenario, work, forms, info, canReturn, teaching, allLessons, children, ...initial }: Props) {
  const [scores, setScores] = useState(initial.scores);
  const [comments, setComments] = useState(initial.comments);
  const [lessons, setLessons] = useState(initial.lessons);
  // Scoring it all again brings new scores from the server. What's being typed stays.
  const [loaded, setLoaded] = useState(initial.scores);
  if (loaded !== initial.scores) {
    setLoaded(initial.scores);
    setScores(initial.scores);
    setComments(initial.comments);
    setLessons(initial.lessons);
  }
  const { percent, waiting } = summarize(scenario.content.tasks, scores);

  const desk = useMemo<Desk>(() => {
    const merge = (result: { ok: boolean; message?: string; scores?: ScoreRow[] }) => {
      if (result.scores) setScores(result.scores);
      return result;
    };
    const put = (result: { ok: boolean; message?: string; comment?: SubmissionComment }) => {
      const saved = result.comment;
      if (saved) setComments((now) => (now.some((c) => c.id === saved.id) ? now.map((c) => (c.id === saved.id ? saved : c)) : [...now, saved]));
      return result;
    };
    return {
      score: async (row, score, comment) => merge(await scoreItem(slug, versionId, { taskId: row.task_id, item: row.item, score, comment })),
      accept: async (taskId) => merge(await acceptSuggested(slug, versionId, taskId)),
      addComment: async (comment) => put(await addComment(slug, submissionId, versionId, comment)),
      saveComment: async (id, change) => put(await saveComment(slug, id, change)),
      dropComment: async (id) => {
        const result = await dropComment(slug, id);
        if (result.ok) setComments((now) => now.filter((c) => c.id !== id));
        return result;
      },
    };
  }, [slug, submissionId, versionId]);

  const next = () => {
    const row = document.querySelector<HTMLElement>("[data-waiting]");
    row?.closest("details")?.setAttribute("open", "");
    row?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  return (
    <ReviewProvider value={{ ...info, desk, comments }}>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-8">
          {children}
          <Results scenario={scenario} work={work} scores={scores} feedback={{}} forms={forms} hideTotal />
        </div>
        <aside aria-label="Your review" className="space-y-6 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:pr-1">
          <section aria-label="Score" className="space-y-2 rounded-xl border bg-card p-4">
            <p className="text-3xl font-semibold tabular-nums">{percent === null ? "–" : `${Math.round(percent)}%`}</p>
            <p className="text-sm text-muted-foreground" role="status">
              {waiting === 0 ? "Everything is scored." : `So far. Still to score: ${waiting}.`}
            </p>
            {waiting > 0 && (
              <Button type="button" size="sm" variant="outline" onClick={next}>
                <ArrowDownIcon aria-hidden />
                Next to score
              </Button>
            )}
          </section>
          <Lessons
            slug={slug}
            ids={{ submissionId, versionId }}
            lessons={lessons}
            onChange={setLessons}
            suggested={suggestLessons(scenario, scores, teaching.objectives, teaching.lessons)}
            all={allLessons}
          />
          <Decide
            slug={slug}
            ids={{ submissionId, versionId }}
            initial={initial.summary}
            feedback={initial.feedback}
            waiting={waiting}
            unkept={comments.filter((c) => c.suggested).length}
            canReturn={canReturn}
          />
        </aside>
      </div>
    </ReviewProvider>
  );
}

type Ids = { submissionId: string; versionId: string };

function Lessons({ slug, ids, lessons, onChange, suggested, all }: { slug: string; ids: Ids; lessons: ReviewLesson[]; onChange: React.Dispatch<React.SetStateAction<ReviewLesson[]>>; suggested: { id: string; title: string; module: string; reason: string }[]; all: Props["allLessons"] }) {
  const { state, pending, run } = useSaving();
  const chosen = new Set(lessons.map((l) => l.lesson_id));
  const add = (l: { id: string; title: string; module: string; reason: string }) =>
    run(
      () => addLesson(slug, ids.submissionId, ids.versionId, l.id, l.reason),
      () => onChange((now) => [...now.filter((x) => x.lesson_id !== l.id), { lesson_id: l.id, title: l.title, module: l.module, reason: l.reason }]),
    );
  const left = suggested.filter((s) => !chosen.has(s.id));
  const others = all.filter((l) => !chosen.has(l.id) && !left.some((s) => s.id === l.id));
  if (!all.length) return null;
  return (
    <section aria-labelledby="lessons-title" className="space-y-2">
      <h2 id="lessons-title" className="font-medium">
        Lessons to go back to
      </h2>
      {lessons.length > 0 && (
        <ul className="divide-y rounded-lg border text-sm">
          {lessons.map((l) => (
            <li key={l.lesson_id} className="flex items-start gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{l.title}</p>
                {l.reason && <p className="text-xs text-muted-foreground">{l.reason}</p>}
              </div>
              <Button type="button" variant="ghost" size="icon-xs" aria-label={`Take off ${l.title}`} disabled={pending} onClick={() => run(() => dropLesson(slug, ids.versionId, l.lesson_id), () => onChange((now) => now.filter((x) => x.lesson_id !== l.lesson_id)))}>
                <XIcon aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {left.length > 0 && (
        <ul className="space-y-1 text-sm" aria-label="Suggested from what was missed">
          {left.map((s) => (
            <li key={s.id} className="flex items-start gap-2 rounded-lg border border-dashed px-3 py-2">
              <div className="min-w-0 flex-1">
                <p>{s.title}</p>
                <p className="text-xs text-muted-foreground">{s.reason}</p>
              </div>
              <Button type="button" variant="outline" size="icon-xs" aria-label={`Add ${s.title}`} disabled={pending} onClick={() => add(s)}>
                <PlusIcon aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <NativeSelect
          aria-label="Add a lesson"
          value=""
          disabled={pending}
          onChange={(e) => {
            const lesson = others.find((l) => l.id === e.target.value);
            if (lesson) add({ ...lesson, reason: "" });
          }}
        >
          <option value="">Add another lesson…</option>
          {others.map((l) => (
            <option key={l.id} value={l.id}>
              {l.module}: {l.title}
            </option>
          ))}
        </NativeSelect>
      )}
      {!state.ok && <FormMessage state={state} />}
    </section>
  );
}

function Decide({ slug, ids, initial, feedback, waiting, unkept, canReturn }: { slug: string; ids: Ids; initial: string; feedback: TaskFeedback; waiting: number; unkept: number; canReturn: boolean }) {
  const confirmIt = useConfirm();
  const [summary, setSummary] = useState(initial);
  const [stored, setStored] = useState(initial);
  const [failed, setFailed] = useState(false);
  const { state, pending, run } = useSaving();
  const [going, setGoing] = useState<ReviewDecision | null>(null);
  const impressions = Object.values(feedback);

  useEffect(() => {
    if (summary === stored) return;
    const timer = setTimeout(async () => {
      const result = await saveSummary(slug, ids.versionId, summary).catch(() => ({ ok: false }));
      if (result.ok) setStored(summary);
      setFailed(!result.ok);
    }, SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [summary, stored, slug, ids.versionId]);

  const decide = async (decision: ReviewDecision) => {
    const dropped = unkept > 0 ? ` AI's ${unkept === 1 ? "suggested comment" : `${unkept} suggested comments`} you haven't kept will be deleted.` : "";
    const ask =
      decision === "returned"
        ? `Send this back for changes? The trainee sees your summary and comments, but no scores or answers, and can change everything with the book open. AI's explanations of scores you accepted stay hidden until you approve.${dropped}`
        : canReturn
          ? `Approve this? The trainee sees the results, the answers and your comments.${dropped}`
          : `Send your review? The trainee sees your summary and comments.${dropped}`;
    if (!(await confirmIt({ ...splitQuestion(ask), confirm: decision === "returned" ? "Send it back" : canReturn ? "Approve" : "Send the review" }))) return;
    setGoing(decision);
    run(async () => {
      const result = await decideReview(slug, ids.submissionId, ids.versionId, decision, summary);
      if (result.ok) toast.success(result.message);
      return result;
    });
  };

  return (
    <section aria-labelledby="summary-title" className="space-y-3">
      <div className="space-y-1.5">
        <Label id="summary-title" htmlFor="summary">
          Summary for the trainee
        </Label>
        <Textarea id="summary" rows={5} maxLength={8000} placeholder="What went well, and what to work on." value={summary} onChange={(e) => setSummary(e.target.value)} />
        <p className="text-xs text-muted-foreground" role="status">
          {summary === stored ? "They see it when you send your review." : failed ? "Not saved yet. It's sent with your review all the same." : "Saving…"}
        </p>
      </div>
      {impressions.length > 0 && (
        <details className="rounded-lg border px-3 py-2 text-sm">
          <summary className="cursor-pointer">AI&apos;s impression</summary>
          <div className="mt-2 space-y-2">
            {impressions.map((f, i) => (
              <p key={i} className="text-muted-foreground">
                {f.strength} {f.next}
              </p>
            ))}
            <Button type="button" size="xs" variant="outline" onClick={() => setSummary((now) => [now.trim(), ...impressions.map((f) => `${f.strength} ${f.next}`)].filter(Boolean).join("\n\n").slice(0, 8_000))}>
              Add to the summary
            </Button>
          </div>
        </details>
      )}
      {!state.ok && <FormMessage state={state} />}
      <div className="flex flex-col gap-2">
        <Button type="button" disabled={pending || waiting > 0} onClick={() => decide("approved")}>
          {pending && going === "approved" ? <Loader2Icon className="animate-spin" aria-hidden /> : canReturn ? <CheckIcon aria-hidden /> : <SendIcon aria-hidden />}
          {canReturn ? "Approve" : "Send my review"}
        </Button>
        {canReturn && (
          <Button type="button" variant="outline" disabled={pending} onClick={() => decide("returned")}>
            {pending && going === "returned" ? <Loader2Icon className="animate-spin" aria-hidden /> : <Undo2Icon aria-hidden />}
            Send back for changes
          </Button>
        )}
        {waiting > 0 && <p className="text-xs text-muted-foreground">You can approve it once everything is scored.</p>}
      </div>
    </section>
  );
}
