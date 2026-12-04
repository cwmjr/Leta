"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Loader2Icon, PlusIcon, SparklesIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { WriteStatus, useBatchWrite } from "@/components/studio/batch-write";
import { CheckBadge } from "@/components/studio/check-badge";
import { formatUsd } from "@/lib/ai/models";
import { CHECK_COST } from "@/lib/compliance/cost";
import type { CheckOverview } from "@/lib/compliance/types";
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
  /** How the checks of its versions stand. */
  checks: CheckOverview[];
};

const unwritten = (l: LessonRow) => !l.live && !l.archived && !l.draftBlocks;

type Props = {
  slug: string;
  lessons: LessonRow[];
  reorder: (ids: string[]) => Promise<ActionState>;
  /** Missing when AI isn't connected. */
  write?: (lessonId: string) => Promise<WriteState>;
  /** Checks what was just written against the law and policy. */
  check: (lessonId: string) => Promise<ActionState>;
};

export function LessonList({ slug, lessons, reorder, write, check }: Props) {
  const { ordered, move, pending } = useOrder(lessons, reorder);
  const { progress, running, start, stop } = useBatchWrite(
    write &&
      (async (id) => {
        const written = await write(id);
        // A check that doesn't work isn't lost: it's done again when the lesson is published.
        if (written.ok) await check(id).catch(() => null);
        return written;
      }),
  );
  const toWrite = ordered.filter(unwritten);
  const writing = ordered.findIndex((l) => progress[l.id]?.state === "writing");

  return (
    <div className="space-y-3">
      {write && (toWrite.length > 0 || running) && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
          <Button type="button" disabled={running} onClick={() => start(toWrite.map((l) => l.id))}>
            {running ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
            {running ? `Writing lesson ${writing + 1}…` : toWrite.length === 1 ? "Write the lesson with AI" : `Write all ${toWrite.length} lessons with AI`}
          </Button>
          {running && (
            <Button type="button" variant="outline" onClick={stop}>
              Stop after this one
            </Button>
          )}
          <p className="min-w-60 flex-1 text-xs text-muted-foreground" aria-live="polite">
            {running
              ? "Each takes two to four minutes, with its check against your law and policy. Keep this page open."
              : `About ${formatUsd((LESSON_COST + CHECK_COST) * toWrite.length)}, with a check of each against your law and policy. Read each lesson's plan first: that's what AI writes from. Every lesson stays a draft until someone publishes it.`}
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
                  {!l.archived && <CheckBadge checks={l.checks} />}
                  <OrderButtons index={i} count={ordered.length} label={l.title} move={move} disabled={pending || running} />
                </div>
                <WriteStatus progress={p} doing="Writing and checking…" />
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
