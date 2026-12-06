"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { CheckIcon, CloudOffIcon, Loader2Icon, TimerIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { titleCase } from "@/lib/title-case";
import { FormMessage } from "@/components/forms/form-message";
import type { LessonForm } from "@/lib/learn/types";
import { TASK_LABELS, type ScenarioContent } from "@/lib/scenarios/content";
import { COMMENT_CATEGORIES, type ReturnedComment } from "@/lib/scenarios/review";
import type { FormChoice, PlayableVideo, WorkspaceLibrary } from "@/lib/scenarios/types";
import { unfinished, type Work } from "@/lib/scenarios/work";
import type { ActionState } from "@/lib/types";
import { Materials } from "./materials";
import { TaskFields } from "./tasks";

export type SaveWorkState = ActionState & { rev?: number; /** Trying again won't help. */ final?: boolean };

type Props = {
  content: ScenarioContent;
  library: WorkspaceLibrary;
  video: PlayableVideo | null;
  initial: Work;
  rev: number;
  /** When the clock runs out, and what time it is now for the server: this computer's clock may be wrong. */
  clock: { deadline: string; now: string } | null;
  /** Missing in a preview, which keeps nothing. */
  save?: (work: Work, rev: number) => Promise<SaveWorkState>;
  handIn: (work: Work, rev: number) => Promise<ActionState>;
  loadForm: (choice: FormChoice) => Promise<LessonForm | null>;
  handInLabel?: string;
  /** For work that came back: what the reviewer said about it. */
  returned?: { summary: React.ReactNode; comments: ReturnedComment[] };
};

const SAVE_AFTER_MS = 1_500;
const RETRY_MS = 8_000;

/** Seconds left, counted from the server's clock. */
function useCountdown(clock: Props["clock"]): number | null {
  const [left, setLeft] = useState(() => (clock ? Math.ceil((Date.parse(clock.deadline) - Date.parse(clock.now)) / 1000) : null));
  useEffect(() => {
    if (!clock) return;
    const ahead = Date.parse(clock.now) - Date.now();
    const tick = () => setLeft(Math.max(0, Math.ceil((Date.parse(clock.deadline) - Date.now() - ahead) / 1000)));
    const timer = setInterval(tick, 1_000);
    return () => clearInterval(timer);
  }, [clock]);
  return left;
}

const showTime = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);

export function Workspace({ content, library, video, initial, rev: initialRev, clock, save, handIn, loadForm, handInLabel = "Submit work", returned }: Props) {
  const forms = library.formsMode === "shown" ? library.forms : null;
  const [work, setWork] = useState(initial);
  const [taskId, setTaskId] = useState(() => (
    content.tasks.find((task) => returned?.comments.some((comment) => comment.taskId === task.id && comment.category !== "praise"))
    ?? content.tasks.find((task) => unfinished(task, initial, forms).length > 0)
    ?? content.tasks[0]
  )?.id ?? "");
  const [openForms, setOpenForms] = useState(library.loadedForms);
  const [side, setSide] = useState<"facts" | "work">(returned ? "work" : "facts");
  const [reviewing, setReviewing] = useState(false);
  const [status, setStatus] = useState<"saved" | "unsaved" | "saving" | "failed">("saved");
  const [problem, setProblem] = useState<ActionState>({ ok: false });
  const [submissionFailed, setSubmissionFailed] = useState(false);
  const [stuck, setStuck] = useState(false);
  const [handingIn, startTransition] = useTransition();
  const left = useCountdown(clock);

  // The newest work and the saved copy it's being compared with, for saves that start from a timer.
  const latest = useRef(initial);
  const stored = useRef(initial);
  const rev = useRef(initialRev);
  const saving = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const heading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);

  useEffect(() => {
    if (!moveFocus.current || side !== "work") return;
    moveFocus.current = false;
    heading.current?.focus();
  }, [reviewing, taskId, side]);

  const flush = useCallback(async (): Promise<boolean> => {
    if (!save) return true;
    if (saving.current) await saving.current;
    if (latest.current === stored.current) return true;
    const sent = latest.current;
    setStatus("saving");
    saving.current = (async () => {
      try {
        const result = await save(sent, rev.current);
        if (!result.ok || result.rev === undefined) {
          setProblem(result);
          if (result.final) setStuck(true);
          setStatus("failed");
          return false;
        }
        rev.current = result.rev;
        stored.current = sent;
        setProblem({ ok: false });
        setStatus(latest.current === sent ? "saved" : "unsaved");
        return true;
      } catch {
        setStatus("failed");
        return false;
      } finally {
        saving.current = null;
      }
    })();
    return saving.current;
  }, [save]);

  const change = (next: Work) => {
    latest.current = next;
    setWork(next);
    if (!save || stuck) return;
    setStatus((s) => (s === "failed" ? s : "unsaved"));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS);
  };

  useEffect(() => {
    if (status !== "failed" || stuck) return;
    const again = setInterval(() => void flush(), RETRY_MS);
    return () => clearInterval(again);
  }, [status, stuck, flush]);

  useEffect(() => {
    if (!save) return;
    const leaving = () => document.visibilityState === "hidden" && void flush();
    const warn = (e: BeforeUnloadEvent) => {
      if (latest.current !== stored.current) e.preventDefault();
    };
    document.addEventListener("visibilitychange", leaving);
    window.addEventListener("beforeunload", warn);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", leaving);
      window.removeEventListener("beforeunload", warn);
    };
  }, [save, flush]);

  const finish = useCallback(
    () =>
      startTransition(async () => {
        setSubmissionFailed(false);
        clearTimeout(timer.current);
        if (saving.current) await saving.current;
        try {
          const result = await handIn(latest.current, rev.current);
          if (result.ok) stored.current = latest.current;
          else {
            setProblem(result);
            setSubmissionFailed(true);
          }
        } catch {
          setProblem({ ok: false, message: "The connection was lost. Check it and try submitting again." });
          setSubmissionFailed(true);
        }
      }),
    [handIn],
  );

  const openForm = async (choice: FormChoice) => {
    const form = openForms[choice.versionId] ?? (await loadForm(choice).catch(() => null));
    if (form) setOpenForms((now) => ({ ...now, [choice.versionId]: form }));
    return !!form;
  };

  const ranOut = left === 0;
  const collected = useRef(false);
  useEffect(() => {
    if (!ranOut || collected.current) return;
    collected.current = true;
    finish();
  }, [ranOut, finish]);

  const checklist = content.tasks.map((task) => ({ task, missing: unfinished(task, work, forms), label: task.title || TASK_LABELS[task.type] }));
  const current = checklist.findIndex((item) => item.task.id === taskId);
  const task = (checklist[current] ?? checklist[0])?.task;
  const next = [...checklist.slice(current + 1), ...checklist.slice(0, Math.max(current, 0))].find((item) => item.missing.length);
  const filled = checklist.filter((item) => item.missing.length === 0).length;
  const frozen = handingIn || ranOut;
  const remarks = (id: string | undefined) => returned?.comments.filter((c) => c.taskId === id) ?? [];

  const showTask = (id: string) => {
    moveFocus.current = reviewing || id !== taskId || side !== "work";
    setTaskId(id);
    setReviewing(false);
    setSide("work");
  };

  const reviewWork = () => {
    moveFocus.current = !reviewing || side !== "work";
    setReviewing(true);
    setSide("work");
  };

  return (
    <div className="space-y-4">
      <div className="sticky top-14 z-20 -mx-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-background/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6">
        {left !== null && (
          <p className={`flex items-center gap-1.5 text-sm font-medium tabular-nums ${left <= 300 ? "text-destructive" : ""}`}>
            <TimerIcon className="size-4" aria-hidden />
            {ranOut ? "Time's up" : `${showTime(left)} left`}
          </p>
        )}
        {/* Read out at the moments that matter, not every second. */}
        <p className="sr-only" aria-live="polite">
          {left === 300 ? "5 minutes left" : left === 60 ? "1 minute left" : ""}
        </p>
        <p className="text-sm font-medium tabular-nums" role="status">{filled} of {checklist.length} tasks filled in</p>
        <p className="flex flex-1 items-center gap-1.5 text-xs text-muted-foreground" role="status">
          {!save && "Nothing here is saved."}
          {save && status === "saved" && (
            <>
              <CheckIcon className="size-3.5" aria-hidden /> Saved
            </>
          )}
          {save && (status === "saving" || status === "unsaved") && "Saving…"}
          {save && status === "failed" && (
            <span className="flex items-center gap-1.5 text-destructive">
              <CloudOffIcon className="size-3.5" aria-hidden /> {stuck ? "Not saved" : "Not saved. Trying again…"}
            </span>
          )}
        </p>
        <div className="flex gap-1 lg:hidden" role="group" aria-label="Show">
          <Button type="button" size="sm" variant={side === "facts" ? "secondary" : "ghost"} aria-pressed={side === "facts"} onClick={() => setSide("facts")}>
            The call
          </Button>
          <Button type="button" size="sm" variant={side === "work" ? "secondary" : "ghost"} aria-pressed={side === "work"} onClick={() => setSide("work")}>
            Your work
          </Button>
        </div>
        <Button
          type="button"
          size="sm"
          disabled={handingIn || (ranOut ? !submissionFailed : stuck)}
          onClick={ranOut ? finish : reviewWork}
        >
          {handingIn && <Loader2Icon className="animate-spin" aria-hidden />}
          {handingIn ? "Submitting…" : ranOut && submissionFailed ? "Retry submission" : save ? "Review and submit" : "Review before scoring"}
        </Button>
      </div>
      <FormMessage state={problem} />
      {returned?.summary}

      <div className="grid items-start gap-6 lg:grid-cols-[5fr_7fr]">
        <div className={`${side === "facts" ? "" : "hidden"} lg:sticky lg:top-30 lg:block lg:max-h-[calc(100dvh-9rem)] lg:overflow-y-auto lg:pr-2`}>
          <Materials content={content} video={video} notes={work.notes} onNotes={frozen ? undefined : (notes) => change({ ...work, notes })} />
          <Button type="button" variant="outline" className="mt-4 lg:hidden" onClick={() => showTask(taskId)}>Go to tasks</Button>
        </div>
        <fieldset disabled={frozen} className={`${side === "work" ? "" : "hidden"} min-w-0 space-y-4 lg:block`}>
          <legend className="sr-only">Your work</legend>
          {content.tasks.length > 1 && (
            <div className="flex flex-wrap gap-1 rounded-lg border p-1" role="group" aria-label="Tasks">
              {checklist.map(({ task: t, label, missing }) => (
                <Button key={t.id} type="button" size="sm" variant={!reviewing && t.id === task?.id ? "secondary" : "ghost"} aria-pressed={!reviewing && t.id === task?.id} onClick={() => showTask(t.id)}>
                  {label}
                  {missing.length === 0 && <CheckIcon className="text-emerald-600" aria-label="Filled in" />}
                  {remarks(t.id).length > 0 && (
                    <span className="rounded bg-amber-100 px-1 text-xs text-foreground tabular-nums dark:bg-amber-950">
                      {remarks(t.id).length}
                      <span className="sr-only"> comments</span>
                    </span>
                  )}
                </Button>
              ))}
            </div>
          )}
          {reviewing ? (
            <section className="space-y-4 rounded-xl border bg-card p-4">
              <h2 ref={heading} tabIndex={-1} className="scroll-mt-40 text-lg font-semibold">Review Your Work</h2>
              <ul className="divide-y rounded-lg border">
                {checklist.map(({ task: item, label, missing }) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <div>
                      <p className="text-sm font-medium">{label}</p>
                      <p className="text-xs text-muted-foreground">{missing.length ? missing.join(" · ") : "Filled in"}</p>
                    </div>
                    <Button type="button" size="sm" variant="outline" onClick={() => showTask(item.id)} aria-label={`Open ${label}`}>Open</Button>
                  </li>
                ))}
              </ul>
              {save && <p className="text-sm text-muted-foreground">Submitting ends this attempt.</p>}
              <Button type="button" disabled={stuck} onClick={finish}>{filled < checklist.length ? `${handInLabel} anyway` : handInLabel}</Button>
            </section>
          ) : task && (
            <section aria-label={task.title || TASK_LABELS[task.type]} className="rounded-xl border bg-card p-4">
              <h2 ref={heading} tabIndex={-1} className="mb-3 scroll-mt-40 text-lg font-semibold">{task.title || titleCase(TASK_LABELS[task.type])}</h2>
              {remarks(task.id).length > 0 && (
                <ul aria-label="What your reviewer said" className="mb-5 space-y-2 text-sm">
                  {remarks(task.id).map((c) => (
                    <li key={c.id} className={`rounded-lg px-3 py-2 ${c.category === "praise" ? "bg-emerald-100/60 dark:bg-emerald-950" : "bg-amber-100/60 dark:bg-amber-950"}`}>
                      <p className="text-xs text-muted-foreground">{[c.label, c.category !== "other" && COMMENT_CATEGORIES[c.category]].filter(Boolean).join(" · ")}</p>
                      {c.quote && <p className="my-1 line-clamp-3 border-l-2 border-foreground/20 pl-2 text-muted-foreground">{c.quote}</p>}
                      <p className="whitespace-pre-line">{c.body}</p>
                    </li>
                  ))}
                </ul>
              )}
              <TaskFields key={task.id} task={task} work={work} library={{ ...library, loadedForms: openForms }} loadForm={openForm} onChange={(response) => change({ ...work, tasks: { ...work.tasks, [task.id]: response } })} />
              {next && <Button type="button" variant="outline" className="mt-4" onClick={() => showTask(next.task.id)}>Next unfinished task</Button>}
            </section>
          )}
        </fieldset>
      </div>
    </div>
  );
}
