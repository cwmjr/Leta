"use client";

import { useId, useState } from "react";
import { CheckCircle2Icon, CircleDashedIcon, HourglassIcon, Loader2Icon, SparklesIcon, XCircleIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage } from "@/components/forms/form-message";
import type { Task } from "@/lib/scenarios/content";
import { textOf } from "@/lib/scenarios/review";
import type { ScoreRow } from "@/lib/scenarios/types";
import type { Work } from "@/lib/scenarios/work";
import { CommentList, CommentOn, CommentedText, useSaving } from "./comments";
import { useReview } from "./review-context";

export const MARKS = {
  correct: { icon: CheckCircle2Icon, className: "text-emerald-600 dark:text-emerald-400", label: "Right" },
  partial: { icon: CircleDashedIcon, className: "text-amber-600 dark:text-amber-400", label: "Partly right" },
  incorrect: { icon: XCircleIcon, className: "text-destructive", label: "Not right" },
  review: { icon: HourglassIcon, className: "text-muted-foreground", label: "Waiting to be scored" },
} as const;

export const points = (n: number) => String(Math.round(Number(n) * 100) / 100);

/** What something got, and who decided. */
export function Points({ row: r }: { row: ScoreRow }) {
  const { people } = useReview();
  return (
    <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
      {r.status === "review" ? `${points(r.max_score)} to score` : `${points(r.score)} of ${points(r.max_score)}`}
      {r.scored_by === "ai" && <span className="block">by AI</span>}
      {r.scored_by === "reviewer" && <span className="block">by {people[r.reviewed_by ?? ""] ?? "a reviewer"}</span>}
    </span>
  );
}

function ScoreForm({ row: r, close }: { row: ScoreRow; close: () => void }) {
  const { desk } = useReview();
  const id = useId();
  const [score, setScore] = useState(r.status === "review" ? (r.suggested_score === null ? "" : points(r.suggested_score)) : points(r.score));
  const [comment, setComment] = useState(r.scored_by === "reviewer" ? r.comment : r.status === "review" ? r.suggested_note : "");
  const { state, pending, run } = useSaving();
  const value = score.trim() === "" ? NaN : Number(score);
  const fits = value >= 0 && value <= r.max_score;
  return (
    <form
      className="space-y-3 rounded-lg border bg-card p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (fits) run(() => desk!.score(r, value, comment), close);
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor={`${id}-score`}>Points, of {points(r.max_score)}</Label>
          <Input id={`${id}-score`} type="number" inputMode="decimal" step="any" min={0} max={r.max_score} autoFocus className="w-28 tabular-nums" value={score} aria-invalid={score !== "" && !fits} onChange={(e) => setScore(e.target.value)} />
        </div>
        <div className="flex gap-1" role="group" aria-label="Quick scores">
          {([["All", 1], ["Half", 0.5], ["None", 0]] as const).map(([label, share]) => (
            <Button key={label} type="button" size="sm" variant="outline" onClick={() => setScore(points(r.max_score * share))}>
              {label}
            </Button>
          ))}
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${id}-comment`}>
          Comment for the trainee <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Textarea id={`${id}-comment`} rows={2} maxLength={4000} value={comment} onChange={(e) => setComment(e.target.value)} />
      </div>
      {!state.ok && <FormMessage state={state} />}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending || !fits}>
          {pending && <Loader2Icon className="animate-spin" aria-hidden />}
          Save score
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={close}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** What AI suggests, what the reviewer said, and the buttons to change it. `children` go next to those. */
export function ScoreControls({ row: r, children }: { row: ScoreRow; children?: React.ReactNode }) {
  const { desk, previous } = useReview();
  const [open, setOpen] = useState(false);
  const { state, pending, run } = useSaving();
  const waiting = r.status === "review";
  const last = previous?.scores.find((s) => s.task_id === r.task_id && s.item === r.item && s.status !== "review");
  return (
    <>
      {r.comment.trim() && <p className="rounded-md bg-muted px-3 py-2 whitespace-pre-line">{r.comment}</p>}
      {desk && (
        <div className="space-y-2">
          {waiting && r.suggested_score !== null && !open && (
            <div className="space-y-1 rounded-md border border-dashed px-3 py-2">
              <p className="flex items-center gap-1 text-xs font-medium">
                <SparklesIcon className="size-3" aria-hidden /> AI suggests {points(r.suggested_score)} of {points(r.max_score)}
              </p>
              <p className="whitespace-pre-line">{r.suggested_note}</p>
            </div>
          )}
          {open ? (
            <ScoreForm row={r} close={() => setOpen(false)} />
          ) : (
            <div className="flex flex-wrap items-center gap-1">
              {waiting && r.suggested_score !== null && (
                <Button type="button" size="xs" variant="secondary" disabled={pending} onClick={() => run(() => desk.score(r, r.suggested_score, r.suggested_note))}>
                  {pending && <Loader2Icon className="animate-spin" aria-hidden />}
                  Accept
                </Button>
              )}
              <Button type="button" size="xs" variant={waiting && r.suggested_score === null ? "secondary" : "ghost"} disabled={pending} onClick={() => setOpen(true)}>
                {waiting ? (r.suggested_score === null ? "Score it" : "Score it yourself") : "Change the score"}
              </Button>
              {r.scored_by === "reviewer" && (
                <Button type="button" size="xs" variant="ghost" disabled={pending} onClick={() => run(() => desk.score(r, null, ""))}>
                  {r.original_status === "review" ? "Take it back" : `Back to ${points(r.suggested_score ?? 0)}, as ${r.suggested_by === "ai" ? "AI" : "the answers"} had it`}
                </Button>
              )}
              {children}
              {last && <span className="px-2 text-xs text-muted-foreground tabular-nums">Last time: {points(last.score)} of {points(last.max_score)}</span>}
            </div>
          )}
          {!state.ok && <FormMessage state={state} />}
        </div>
      )}
    </>
  );
}

/** Everything that was checked in a task, one by one. */
export function ScoreRows({ task, rows, work }: { task: Task; rows: ScoreRow[]; work: Work }) {
  const { comments } = useReview();
  if (!rows.length) return null;
  return (
    <ul className="divide-y rounded-lg border text-sm">
      {rows.map((r) => {
        const mark = MARKS[r.status];
        const written = textOf(task, r.item, work);
        const own = comments.filter((c) => c.task_id === task.id && c.target === r.item);
        return (
          <li key={r.item} data-waiting={r.status === "review" || undefined} className="flex scroll-mt-32 items-start gap-3 px-3 py-2.5">
            <mark.icon className={`mt-0.5 size-4 shrink-0 ${mark.className}`} aria-label={mark.label} />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="font-medium">{r.label}</p>
              {written?.trim() && (
                <div className="border-l-2 pl-3">
                  <CommentedText task={task} target={r.item} text={written} />
                </div>
              )}
              {r.note && (
                <p className="whitespace-pre-line text-muted-foreground">
                  {(r.status === "review" || r.original_status === "review") && "Expected: "}
                  {r.note}
                </p>
              )}
              {!written?.trim() && <CommentList comments={own} />}
              <ScoreControls row={r}>
                {!r.item.startsWith("criterion:") && (
                  <CommentOn taskId={task.id} target={r.item}>
                    Comment
                  </CommentOn>
                )}
              </ScoreControls>
            </div>
            <Points row={r} />
          </li>
        );
      })}
    </ul>
  );
}
