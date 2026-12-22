"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ArrowDownIcon, ArrowUpIcon, CheckCircle2Icon, CircleDashedIcon, Loader2Icon, RotateCcwIcon, SparklesIcon, XCircleIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormFiller, type FieldMark, type FillValues } from "@/components/form-filler/form-filler";
import { FormMessage } from "@/components/forms/form-message";
import type { BlockOf } from "@/lib/learn/blocks";
import { MAX_WRITING_CHARS } from "@/lib/learn/limits";
import type { AttemptResult, SavedAttempt, WritingFeedback } from "@/lib/learn/types";
import type { ActionState } from "@/lib/types";
import { Facts, Unavailable } from "./reading-blocks";
import { LessonText, useLesson } from "./context";

export type SubmitState = ActionState & { result?: AttemptResult; passed?: boolean };
export type ExerciseProps<B> = {
  block: B;
  saved?: SavedAttempt;
  /** Hands the answer in; the result also updates the lesson's progress. */
  submit: (input: unknown) => Promise<SubmitState>;
};

const VERDICT = {
  yes: { icon: CheckCircle2Icon, className: "text-emerald-600 dark:text-emerald-400", label: "Met" },
  partly: { icon: CircleDashedIcon, className: "text-amber-600 dark:text-amber-400", label: "Partly met" },
  no: { icon: XCircleIcon, className: "text-destructive", label: "Not met" },
} as const;

/** Runs a submission and keeps its outcome, starting from what was handed in before. */
function useAttempt<T extends AttemptResult["type"]>(type: T, saved: SavedAttempt | undefined, submit: (input: unknown) => Promise<SubmitState>) {
  type Result = Extract<AttemptResult, { type: T }>;
  const [result, setResult] = useState<Result | null>(saved?.result.type === type ? (saved.result as Result) : null);
  const [error, setError] = useState<ActionState>({ ok: false });
  const [pending, startTransition] = useTransition();
  const run = (input: unknown, onSaved?: () => void) =>
    startTransition(async () => {
      const state = await submit(input);
      if (state.ok && state.result?.type === type) {
        setResult(state.result as Result);
        setError({ ok: false });
        onSaved?.();
      } else setError({ ok: false, message: state.message ?? "That didn't work. Try again." });
    });
  return { result, setResult, error, pending, run };
}

// ---------------------------------------------------------------------------------------------
// Knowledge check
// ---------------------------------------------------------------------------------------------
export function KnowledgeCheckBlock({ block, saved, submit }: ExerciseProps<BlockOf<"knowledge_check">>) {
  const { result, setResult, error, pending, run } = useAttempt("knowledge_check", saved, submit);
  const [answers, setAnswers] = useState<Record<string, string[]>>(() => (saved?.response as { answers?: Record<string, string[]> } | undefined)?.answers ?? {});
  const focusQuestion = useRef<string | undefined>(undefined);
  const form = useRef<HTMLFormElement>(null);
  const locked = result !== null;
  // An ordering question counts as answered from the start: its steps are always in some order.
  const given = (q: BlockOf<"knowledge_check">["questions"][number]) => answers[q.id] ?? (q.kind === "order" ? q.choices.map((c) => c.id) : []);
  const unanswered = block.questions.filter((q) => given(q).length === 0).length;

  useEffect(() => {
    if (locked || !focusQuestion.current) return;
    form.current?.querySelectorAll<HTMLElement>("[data-question]").forEach((question) => {
      if (question.dataset.question === focusQuestion.current) question.focus();
    });
    focusQuestion.current = undefined;
  }, [locked]);

  return (
    <form
      ref={form}
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        run({ answers: Object.fromEntries(block.questions.map((q) => [q.id, given(q)])) });
      }}
    >
      {block.questions.map((q, n) => {
        const outcome = result?.result.questions[q.id];
        const choice = given(q);
        return (
          <fieldset key={q.id} disabled={locked || pending} data-question={q.id} tabIndex={-1} className="scroll-mt-28 space-y-2">
            <legend className="text-sm font-medium">
              {block.questions.length > 1 && `${n + 1}. `}
              {q.prompt}
              {q.kind === "multiple" && <span className="font-normal text-muted-foreground"> Choose every right answer.</span>}
              {q.kind === "order" && <span className="font-normal text-muted-foreground"> Put these in order.</span>}
            </legend>
            {q.kind === "order" ? (
              <ol className="space-y-1.5">
                {choice.map((id, i) => {
                  const c = q.choices.find((x) => x.id === id);
                  const move = (to: number) => {
                    const next = [...choice];
                    next.splice(to, 0, ...next.splice(i, 1));
                    setAnswers((a) => ({ ...a, [q.id]: next }));
                  };
                  return (
                    <li key={id} className="flex items-center gap-2 rounded-lg border bg-card px-3 py-1.5 text-sm">
                      <span className="w-5 text-muted-foreground tabular-nums">{i + 1}.</span>
                      <span className="flex-1">{c?.text}</span>
                      {outcome && (outcome.correctIds[i] === id ? <CheckCircle2Icon className="size-4 text-emerald-600" aria-label="In the right place" /> : <XCircleIcon className="size-4 text-destructive" aria-label={`Belongs at ${outcome.correctIds.indexOf(id) + 1}`} />)}
                      {!locked && (
                        <>
                          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move "${c?.text}" up`} disabled={i === 0} onClick={() => move(i - 1)}>
                            <ArrowUpIcon aria-hidden />
                          </Button>
                          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move "${c?.text}" down`} disabled={i === choice.length - 1} onClick={() => move(i + 1)}>
                            <ArrowDownIcon aria-hidden />
                          </Button>
                        </>
                      )}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <ul className="space-y-1.5">
                {q.choices.map((c) => {
                  const on = choice.includes(c.id);
                  const right = outcome?.correctIds.includes(c.id);
                  return (
                    <li key={c.id}>
                      <label
                        className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-sm ${locked ? "" : "cursor-pointer hover:bg-muted/50"} ${outcome && right ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950" : outcome && on ? "border-destructive bg-destructive/5" : on ? "border-primary" : ""}`}
                      >
                        <input
                          type={q.kind === "single" ? "radio" : "checkbox"}
                          name={`${block.id}-${q.id}`}
                          className="mt-0.5 size-4 shrink-0 accent-primary"
                          checked={on}
                          onChange={(e) =>
                            setAnswers((a) => ({ ...a, [q.id]: q.kind === "single" ? [c.id] : e.target.checked ? [...(a[q.id] ?? []), c.id] : (a[q.id] ?? []).filter((x) => x !== c.id) }))
                          }
                        />
                        <span className="flex-1">{c.text}</span>
                        {outcome && right && <span className="text-xs text-emerald-700 dark:text-emerald-300">Right answer</span>}
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            {outcome && (
              <p role="status" className="flex items-start gap-2 text-sm">
                {outcome.correct ? <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden /> : <XCircleIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />}
                <span>
                  <span className="font-medium">{outcome.correct ? "Right." : "Not quite."}</span> {outcome.explanation}
                </span>
              </p>
            )}
          </fieldset>
        );
      })}
      <FormMessage state={error} />
      {result ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm font-medium">
            {result.result.score} of {result.result.max} right
          </p>
          {result.result.score < result.result.max && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  // Keep what was right; the rest is answered again.
                  focusQuestion.current = block.questions.find((q) => !result.result.questions[q.id]?.correct)?.id;
                  setAnswers((a) => Object.fromEntries(Object.entries(a).filter(([q]) => result.result.questions[q]?.correct)));
                  setResult(null);
                }}
              >
                <RotateCcwIcon aria-hidden />
                Retry missed questions
              </Button>
              <p className="text-xs text-muted-foreground">Get every question right to finish the lesson. You can try as often as you like.</p>
            </>
          )}
        </div>
      ) : (
        <Button type="submit" disabled={pending || unanswered > 0}>
          {pending && <Loader2Icon className="animate-spin" aria-hidden />}
          {unanswered > 0 ? `${unanswered} to answer` : "Check answers"}
        </Button>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------------------------------
// Writing: practice and fix-the-report
// ---------------------------------------------------------------------------------------------
/**
 * Keeps unfinished writing in this browser, so closing the page doesn't lose it. The key names the
 * person, since station computers are shared, and it's removed once the work is handed in.
 */
function useDraft(storageKey: string | null, initial: string) {
  const [text, setText] = useState(initial);
  useEffect(() => {
    if (!storageKey) return;
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) setText(stored); // eslint-disable-line react-hooks/set-state-in-effect -- storage is only readable after mount
    } catch {
      // Storage can be blocked; the exercise still works.
    }
  }, [storageKey]);
  const update = (next: string) => {
    setText(next);
    if (!storageKey) return;
    try {
      if (next) localStorage.setItem(storageKey, next);
      else localStorage.removeItem(storageKey);
    } catch {}
  };
  const forget = () => {
    if (!storageKey) return;
    try {
      localStorage.removeItem(storageKey);
    } catch {}
  };
  return { text, update, forget };
}

function Feedback({ feedback, notice, labels }: { feedback: WritingFeedback; notice: string | null; labels: Record<string, string> }) {
  const { slug } = useLesson();
  if (!feedback) return notice ? <p className="rounded-lg bg-muted p-3 text-sm">{notice}</p> : null;
  return (
    <div className="space-y-3" role="status">
      <ul className="divide-y rounded-lg border">
        {feedback.items.map((item) => {
          const v = VERDICT[item.met];
          return (
            <li key={item.id} className="flex items-start gap-3 px-3 py-2.5 text-sm">
              <v.icon className={`mt-0.5 size-4 shrink-0 ${v.className}`} aria-label={v.label} />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{labels[item.id]}</span>
                <span className="block text-muted-foreground">{item.comment}</span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-sm">
        <span className="font-medium">What you did well: </span>
        {feedback.strength}
      </p>
      <p className="text-sm">
        <span className="font-medium">Work on next: </span>
        {feedback.next}
      </p>
      <p className="text-xs text-muted-foreground">This feedback is automatic and can be wrong.{slug && <> If it doesn&apos;t seem right, ask your FTO.</>}</p>
    </div>
  );
}

type WritingProps = { block: BlockOf<"practice"> | BlockOf<"fix_it">; saved?: SavedAttempt; submit: (input: unknown) => Promise<SubmitState> };

export function WritingBlock({ block, saved, submit }: WritingProps) {
  const { draftsFor } = useLesson();
  const previous = (saved?.response as { text?: string } | undefined)?.text;
  const { result, error, pending, run } = useAttempt(block.type, saved, submit);
  const draft = useDraft(draftsFor ? `leta:draft:${draftsFor}:${block.id}` : null, previous ?? (block.type === "fix_it" ? block.flawed : ""));
  const [editing, setEditing] = useState(false);
  const key = result && "key" in result ? result.key : null;
  const labels = useMemo(() => {
    const out: Record<string, string> = {};
    if (key?.type === "practice") for (const c of key.criteria) out[c.id] = c.text;
    if (key?.type === "fix_it") for (const i of key.issues) out[i.id] = i.problem;
    return out;
  }, [key]);
  const showForm = !result || editing;
  const unchanged = block.type === "fix_it" && draft.text.trim() === block.flawed.trim();

  return (
    <div className="space-y-4">
      <LessonText text={block.instructions || (block.type === "fix_it" ? "This report has problems. Find them and write a corrected version." : "")} />
      <Facts text={block.facts} />
      {block.type === "fix_it" && (
        <div className="rounded-lg border p-4">
          <h3 className="mb-2 text-xs font-medium text-muted-foreground uppercase">Report to Fix</h3>
          <p className="text-sm leading-relaxed whitespace-pre-line">{block.flawed}</p>
        </div>
      )}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          run({ text: draft.text }, draft.forget);
          setEditing(false);
        }}
      >
        <Label htmlFor={`write-${block.id}`}>{block.type === "fix_it" ? "Your corrected version" : "Your answer"}</Label>
        <Textarea
          id={`write-${block.id}`}
          value={draft.text}
          onChange={(e) => draft.update(e.target.value)}
          rows={8}
          maxLength={MAX_WRITING_CHARS}
          readOnly={!showForm}
          disabled={pending}
          className={`max-h-[60dvh] ${showForm ? "" : "bg-muted/40"}`}
        />
        <FormMessage state={error} />
        {showForm ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending || !draft.text.trim() || unchanged}>
              {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
              {pending ? "Reading your answer…" : "Hand in for feedback"}
            </Button>
            {unchanged && <p className="text-xs text-muted-foreground">Change the report first.</p>}
            <p className="text-xs text-muted-foreground">Made-up facts only. Never enter real case information.</p>
          </div>
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
            <RotateCcwIcon aria-hidden />
            Revise and hand in again
          </Button>
        )}
      </form>
      {result && key && !pending && (
        <div className="space-y-4">
          <Feedback feedback={result.feedback} notice={result.notice} labels={labels} />
          {key.type === "fix_it" && (
            <details open={!result.feedback} className="rounded-lg border p-4">
              <summary className="cursor-pointer text-sm font-medium">Problems and Corrected Version</summary>
              <ul className="mt-3 space-y-3 text-sm">
                {key.issues.map((i) => (
                  <li key={i.id}>
                    {i.quote && <q className="text-muted-foreground">{i.quote}</q>}
                    <p>{i.problem}</p>
                    {i.fix && <p className="text-muted-foreground">{i.fix}</p>}
                  </li>
                ))}
              </ul>
              <p className="mt-4 border-t pt-4 text-sm leading-relaxed whitespace-pre-line">{key.corrected}</p>
            </details>
          )}
          {key.type === "practice" && (
            <details open={!result.feedback} className="rounded-lg border p-4">
              <summary className="cursor-pointer text-sm font-medium">Example Answer</summary>
              {!result.feedback && (
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
                  {key.criteria.map((c) => (
                    <li key={c.id}>{c.text}</li>
                  ))}
                </ul>
              )}
              <p className="mt-3 text-sm leading-relaxed whitespace-pre-line">{key.modelAnswer}</p>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Form practice
// ---------------------------------------------------------------------------------------------
const FIELD_VERDICT: Record<FieldMark, string> = { correct: "Right", partial: "Partly right", incorrect: "Not right", review: "Compare it yourself" };

export function FormPracticeBlock({ block, saved, submit }: ExerciseProps<BlockOf<"form_practice">>) {
  const { library } = useLesson();
  const form = library.forms[block.formVersionId];
  const { result, setResult, error, pending, run } = useAttempt("form_practice", saved, submit);
  const [values, setValues] = useState<FillValues>(() => (saved?.response as { values?: FillValues } | undefined)?.values ?? {});
  const [active, setActive] = useState<string | null>(null);
  if (!form) return <Unavailable what="This form" />;

  const marks: Record<string, FieldMark> = {};
  for (const g of result?.grades ?? []) if (g.status !== "skipped") marks[g.fieldKey] = g.status;
  const order: FieldMark[] = ["incorrect", "partial", "review", "correct"];
  const rows = (result?.grades ?? [])
    .flatMap((g) => {
      const field = form.fields.find((f) => f.key === g.fieldKey);
      const key = result?.fields.find((f) => f.fieldKey === g.fieldKey);
      return field && key && g.status !== "skipped" ? [{ field, key, mark: g.status as FieldMark }] : [];
    })
    .sort((a, b) => order.indexOf(a.mark) - order.indexOf(b.mark) || a.field.tab_order - b.field.tab_order);
  const display = (field: (typeof form.fields)[number], value: string) =>
    field.field_type === "checkbox" ? (["true", "yes", "x", "checked"].includes(value.toLowerCase()) ? "Ticked" : "Not ticked") : (field.options.find((o) => o.value === value)?.label ?? value);

  return (
    <div className="space-y-4">
      <LessonText text={block.instructions || `Fill in ${form.name} from these facts.`} />
      <Facts text={block.facts} />
      <FormFiller
        pages={form.pages}
        fields={form.fields}
        values={values}
        onChange={(key, value) => setValues((v) => ({ ...v, [key]: value }))}
        readOnly={result !== null || pending}
        marks={result ? marks : undefined}
        activeKey={active}
        onSelect={result ? setActive : undefined}
      />
      <FormMessage state={error} />
      {result ? (
        <div className="space-y-3" role="status">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm font-medium">
              {result.score} of {result.max} points
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setResult(null);
                setActive(null);
              }}
            >
              <RotateCcwIcon aria-hidden />
              Correct it and check again
            </Button>
          </div>
          {result.notice && <p className="rounded-lg bg-muted p-3 text-sm">{result.notice}</p>}
          <ul className="divide-y rounded-lg border text-sm">
            {rows.map(({ field, key, mark }) => {
              const value = values[field.key];
              const answered = typeof value === "boolean" ? (value ? "Ticked" : "Not ticked") : value ? display(field, value) : field.field_type === "checkbox" ? "Not ticked" : "Left empty";
              return (
                <li key={field.key} className={active === field.key ? "bg-amber-50 dark:bg-amber-950" : ""}>
                  <button type="button" className="w-full px-3 py-2.5 text-left" onClick={() => setActive(field.key)}>
                    <span className="flex flex-wrap items-baseline gap-2">
                      <span className="flex-1 font-medium">{field.label}</span>
                      <span className={mark === "correct" ? "text-xs text-emerald-700 dark:text-emerald-300" : mark === "incorrect" ? "text-xs text-destructive" : "text-xs text-amber-700 dark:text-amber-300"}>{FIELD_VERDICT[mark]}</span>
                    </span>
                    {mark !== "correct" && (
                      <span className="mt-1 block space-y-0.5 text-muted-foreground">
                        <span className="block">You wrote: {answered}</span>
                        <span className="block">Expected: {key.blank ? "Leave it empty" : key.expected.map((e) => display(field, e)).join(" or ")}</span>
                      </span>
                    )}
                    {(result.comments[field.key] || (mark !== "correct" && key.explanation)) && <span className="mt-1 block">{result.comments[field.key] || key.explanation}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <Button type="button" disabled={pending || Object.keys(values).length === 0} onClick={() => run({ values })}>
          {pending && <Loader2Icon className="animate-spin" aria-hidden />}
          {pending ? "Checking each cell…" : "Check my form"}
        </Button>
      )}
    </div>
  );
}
