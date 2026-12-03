"use client";

import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { CheckIcon, Loader2Icon, PlusIcon, SparklesIcon, TriangleAlertIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { formatUsd } from "@/lib/ai/models";
import { LESSON_COST } from "@/lib/learn/generate";
import { initialActionState, type ActionState } from "@/lib/types";
import type { WriteState } from "../../actions";
import { OrderButtons, useOrder } from "../../order-buttons";

export type LessonRow = {
  id: string;
  title: string;
  summary: string;
  brief: string;
  live: boolean;
  archived: boolean;
  /** Blocks in the draft, or null when there isn't one. */
  draftBlocks: number | null;
};

type Progress = { state: "waiting" | "writing" | "done" | "failed"; message?: string; notes?: number };

const unwritten = (l: LessonRow) => !l.live && !l.archived && !l.draftBlocks;

type Props = {
  slug: string;
  lessons: LessonRow[];
  reorder: (ids: string[]) => Promise<ActionState>;
  /** Missing when AI isn't connected. */
  write?: (lessonId: string) => Promise<WriteState>;
};

export function LessonList({ slug, lessons, reorder, write }: Props) {
  const { ordered, move, pending } = useOrder(lessons, reorder);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [running, setRunning] = useState(false);
  const stop = useRef(false);
  const toWrite = ordered.filter(unwritten);
  const writing = ordered.findIndex((l) => progress[l.id]?.state === "writing");

  // One at a time, driven from this page, so each lesson is saved as it's finished and the rest can be
  // stopped.
  const writeAll = async (targets: LessonRow[]) => {
    if (!write) return;
    stop.current = false;
    setRunning(true);
    setProgress(Object.fromEntries(targets.map((l) => [l.id, { state: "waiting" }])));
    for (const lesson of targets) {
      if (stop.current) break;
      const set = (p: Progress) => setProgress((all) => ({ ...all, [lesson.id]: p }));
      set({ state: "writing" });
      try {
        const result = await write(lesson.id);
        set(result.ok ? { state: "done", notes: result.notes?.length } : { state: "failed", message: result.message ?? "That didn't work." });
        // An empty budget or a missing connection would fail every other lesson too.
        if (!result.ok && /budget|credits|AI Gateway/i.test(result.message ?? "")) break;
      } catch {
        set({ state: "failed", message: "The connection was lost while this was being written. Reload the page to see whether it was saved." });
        break;
      }
    }
    setProgress((all) => Object.fromEntries(Object.entries(all).filter(([, p]) => p.state !== "waiting")));
    setRunning(false);
  };

  return (
    <div className="space-y-3">
      {write && (toWrite.length > 0 || running) && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
          <Button type="button" disabled={running} onClick={() => writeAll(toWrite)}>
            {running ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
            {running ? `Writing lesson ${writing + 1}…` : toWrite.length === 1 ? "Write the lesson with AI" : `Write all ${toWrite.length} lessons with AI`}
          </Button>
          {running && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                stop.current = true;
              }}
            >
              Stop after this one
            </Button>
          )}
          <p className="min-w-60 flex-1 text-xs text-muted-foreground" aria-live="polite">
            {running
              ? "Each takes one to three minutes. Keep this page open."
              : `About ${formatUsd(LESSON_COST * toWrite.length)}. Read each lesson's plan first: that's what AI writes from. Every lesson stays a draft until someone publishes it.`}
          </p>
        </div>
      )}
      {ordered.length > 0 && (
        <ol className="divide-y rounded-xl border">
          {ordered.map((l, i) => {
            const p = progress[l.id];
            return (
              <li key={l.id} className={`space-y-1 px-4 py-3 ${l.archived ? "opacity-60" : ""}`}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <div className="min-w-48 flex-1">
                    <Link href={`/a/${slug}/studio/lessons/${l.id}`} className="font-medium hover:underline">
                      {i + 1}. {l.title}
                    </Link>
                    {l.summary && <p className="text-sm text-muted-foreground">{l.summary}</p>}
                  </div>
                  {l.archived && <Badge variant="outline">Archived</Badge>}
                  {l.live && <Badge>Published</Badge>}
                  {!!l.draftBlocks && <Badge variant="secondary">{l.live ? "Unpublished changes" : "Draft to review"}</Badge>}
                  {unwritten(l) && !p && <Badge variant="outline">Not written</Badge>}
                  <OrderButtons index={i} count={ordered.length} label={l.title} move={move} disabled={pending || running} />
                </div>
                {p && (
                  <p role="status" className={`flex items-center gap-1.5 text-xs ${p.state === "failed" ? "text-destructive" : "text-muted-foreground"}`}>
                    {p.state === "waiting" && "Waiting"}
                    {p.state === "writing" && (
                      <>
                        <Loader2Icon className="size-3.5 animate-spin" aria-hidden /> Writing…
                      </>
                    )}
                    {p.state === "done" && (
                      <>
                        <CheckIcon className="size-3.5 text-emerald-600" aria-hidden /> Written{p.notes ? `, with ${p.notes} ${p.notes === 1 ? "note" : "notes"} for you to read` : ""}
                      </>
                    )}
                    {p.state === "failed" && (
                      <>
                        <TriangleAlertIcon className="size-3.5 shrink-0" aria-hidden /> {p.message}
                      </>
                    )}
                  </p>
                )}
                {l.brief && unwritten(l) && (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-xs text-muted-foreground">Plan</summary>
                    <p className="mt-1 whitespace-pre-line text-muted-foreground">{l.brief}</p>
                  </details>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

export function AddLessonForm({ create }: { create: (prev: ActionState, formData: FormData) => Promise<ActionState> }) {
  const [state, action] = useActionState(create, initialActionState);
  return (
    <form action={action} className="space-y-2">
      <Label htmlFor="lesson-title">Add a lesson</Label>
      <div className="flex max-w-xl gap-2">
        <Input id="lesson-title" name="title" required maxLength={160} placeholder="Filling in the storage form" />
        <SubmitButton variant="outline">
          <PlusIcon aria-hidden />
          Add
        </SubmitButton>
      </div>
      <FieldError state={state} name="title" />
      <FormMessage state={state} />
    </form>
  );
}
