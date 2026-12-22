"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Loader2Icon, MessageSquarePlusIcon, SparklesIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage } from "@/components/forms/form-message";
import { useDeleteLater } from "@/components/ui/undo";
import { COMMENT_CATEGORIES, changesBetween, inReadingOrder, segments, textOf, trimSpan, type CommentCategory } from "@/lib/scenarios/review";
import type { Task } from "@/lib/scenarios/content";
import type { SubmissionComment } from "@/lib/scenarios/types";
import type { ActionState } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useReview } from "./review-context";

const looks = (c: SubmissionComment) =>
  c.suggested
    ? "bg-violet-100 underline decoration-violet-500 decoration-dashed underline-offset-4 dark:bg-violet-950"
    : c.category === "praise"
      ? "bg-emerald-100 dark:bg-emerald-950"
      : "bg-amber-100 dark:bg-amber-950";

/** Runs something that can be refused, and keeps what it said. */
export function useSaving() {
  const [state, setState] = useState<ActionState>({ ok: true });
  const [pending, startTransition] = useTransition();
  const run = (work: () => Promise<ActionState>, done?: () => void) =>
    startTransition(async () => {
      const result = await work().catch((): ActionState => ({ ok: false, message: "The connection was lost. Check it and try again." }));
      setState(result.ok ? { ok: true } : result);
      if (result.ok) done?.();
    });
  return { state, pending, run };
}

type Draft = { category: CommentCategory; body: string };

function CommentForm({ initial, quote, saveLabel, save, close }: { initial: Draft; quote?: string; saveLabel: string; save: (draft: Draft) => Promise<ActionState>; close: () => void }) {
  const [draft, setDraft] = useState(initial);
  const { state, pending, run } = useSaving();
  const id = useId();
  return (
    <form
      className="w-full space-y-2 rounded-lg border bg-card p-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => save(draft), close);
      }}
    >
      {quote && <p className="line-clamp-3 border-l-2 pl-2 text-xs text-muted-foreground">{quote}</p>}
      <label htmlFor={`${id}-kind`} className="sr-only">
        Kind of comment
      </label>
      <NativeSelect id={`${id}-kind`} value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as CommentCategory })}>
        {Object.entries(COMMENT_CATEGORIES).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </NativeSelect>
      <label htmlFor={`${id}-body`} className="sr-only">
        Comment
      </label>
      <Textarea id={`${id}-body`} rows={3} maxLength={4000} autoFocus placeholder="What should the trainee look at, and why?" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
      {!state.ok && <FormMessage state={state} />}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending || !draft.body.trim()}>
          {pending && <Loader2Icon className="animate-spin" aria-hidden />}
          {saveLabel}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={close}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function CommentItem({ comment: c, number, label, active }: { comment: SubmissionComment; number: number | null; label?: string; active?: boolean }) {
  const { desk, people } = useReview();
  const [editing, setEditing] = useState(false);
  const [gone, setGone] = useState(false);
  const { state, pending, run } = useSaving();
  const deleteLater = useDeleteLater();
  if (gone) return null;
  if (editing && desk) {
    return (
      <li>
        <CommentForm initial={c} quote={c.quote} saveLabel={c.suggested ? "Keep it like this" : "Save"} save={(draft) => desk.saveComment(c.id, draft)} close={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <li className={cn("space-y-1 rounded-lg border px-3 py-2 text-sm", c.suggested && "border-dashed", active && "ring-2 ring-ring")}>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {number !== null && <span className={cn("rounded px-1.5 font-medium text-foreground tabular-nums", looks(c))}>{number}</span>}
        <Badge variant="outline">{COMMENT_CATEGORIES[c.category] ?? "Comment"}</Badge>
        {label && <span>{label}</span>}
        {c.suggested ? (
          <span className="flex items-center gap-1">
            <SparklesIcon className="size-3" aria-hidden /> Suggested automatically. The trainee doesn&apos;t see it unless you keep it.
          </span>
        ) : (
          c.created_by && people[c.created_by] && <span>{people[c.created_by]}</span>
        )}
      </p>
      {c.quote && <p className="line-clamp-2 border-l-2 pl-2 text-xs text-muted-foreground">{c.quote}</p>}
      <p className="whitespace-pre-line">{c.body}</p>
      {desk && (
        <div className="flex flex-wrap gap-1 pt-1">
          {c.suggested && (
            <Button type="button" size="xs" variant="secondary" disabled={pending} onClick={() => run(() => desk.saveComment(c.id, { category: c.category, body: c.body }))}>
              Keep
            </Button>
          )}
          <Button type="button" size="xs" variant="ghost" disabled={pending} onClick={() => setEditing(true)}>
            Change
          </Button>
          <Button type="button" size="xs" variant="ghost" disabled={pending} onClick={() =>
              c.suggested
                ? run(() => desk.dropComment(c.id))
                : deleteLater(c.id, { message: "Comment deleted.", hide: () => setGone(true), restore: () => setGone(false), commit: () => run(() => desk.dropComment(c.id)) })
            }>
            {c.suggested ? "Drop" : "Delete"}
          </Button>
        </div>
      )}
      {!state.ok && <FormMessage state={state} />}
    </li>
  );
}

/** Comments that aren't about words in a text. */
export function CommentList({ comments, labelOf }: { comments: SubmissionComment[]; labelOf?: (c: SubmissionComment) => string }) {
  if (!comments.length) return null;
  return (
    <ul className="space-y-2">
      {comments.map((c) => (
        <CommentItem key={c.id} comment={c} number={null} label={labelOf?.(c)} />
      ))}
    </ul>
  );
}

/** A button that opens a comment about something as a whole. */
export function CommentOn({ taskId, target, children, category = "other" }: { taskId: string; target: string; children: React.ReactNode; category?: CommentCategory }) {
  const { desk } = useReview();
  const [open, setOpen] = useState(false);
  if (!desk) return null;
  return open ? (
    <CommentForm
      initial={{ category, body: "" }}
      saveLabel="Add comment"
      save={(draft) => desk.addComment({ ...draft, task_id: taskId, target, start_at: null, end_at: null, quote: "" })}
      close={() => setOpen(false)}
    />
  ) : (
    <Button type="button" size="xs" variant="ghost" className="text-muted-foreground" onClick={() => setOpen(true)}>
      <MessageSquarePlusIcon aria-hidden />
      {children}
    </Button>
  );
}

type Picked = { start: number; end: number; quote: string; top: number; left: number };

/** Where the reader's selection is in a text, if it starts there. */
function selectionIn(box: HTMLElement, text: string): Picked | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0).cloneRange();
  if (!box.contains(range.startContainer)) return null;
  // A triple click ends at the start of whatever comes next.
  if (!box.contains(range.endContainer)) range.setEnd(box, box.childNodes.length);
  const before = document.createRange();
  before.selectNodeContents(box);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  const span = trimSpan(text, start, Math.min(text.length, start + range.toString().length));
  if (!span) return null;
  const [at, frame] = [range.getBoundingClientRect(), box.getBoundingClientRect()];
  return { ...span, top: at.bottom - frame.top + 6, left: Math.max(0, Math.min(at.left - frame.left, frame.width - 130)) };
}

/** Something the trainee wrote, with the passages that were commented on. Reviewers select words to comment. */
export function CommentedText({ task, target, text, className }: { task: Task; target: string; text: string; className?: string }) {
  const { desk, comments, previous } = useReview();
  const own = inReadingOrder(comments.filter((c) => c.task_id === task.id && c.target === target));
  const numbers = new Map(own.map((c, i) => [c.id, i + 1]));
  const byId = new Map(own.map((c) => [c.id, c]));
  const box = useRef<HTMLParagraphElement>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [writing, setWriting] = useState<Picked | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [changes, setChanges] = useState(false);
  const before = previous ? (textOf(task, target, previous.work) ?? "") : null;
  const changed = before !== null && before.trim() !== text.trim();
  const canPick = !!desk && !changes;

  useEffect(() => {
    if (!canPick) return;
    const look = () => setPicked(box.current && selectionIn(box.current, text));
    document.addEventListener("selectionchange", look);
    return () => document.removeEventListener("selectionchange", look);
  }, [canPick, text]);

  return (
    <div className="space-y-2">
      {changed && (
        <Button type="button" size="xs" variant="outline" aria-pressed={changes} onClick={() => setChanges(!changes)}>
          {changes ? "Show it as it is now" : "Show what changed"}
        </Button>
      )}
      <div className="relative">
        {changes && before !== null ? (
          <p className={cn("leading-relaxed whitespace-pre-line", className)}>
            {changesBetween(before, text).map((part, i) =>
              part.kind === "added" ? (
                <ins key={i} className="bg-emerald-100 no-underline dark:bg-emerald-950">
                  {part.text}
                </ins>
              ) : part.kind === "removed" ? (
                <del key={i} className="bg-red-100 text-muted-foreground dark:bg-red-950">
                  {part.text}
                </del>
              ) : (
                <span key={i}>{part.text}</span>
              ),
            )}
          </p>
        ) : text.trim() ? (
          <p ref={box} className={cn("leading-relaxed whitespace-pre-line", className)}>
            {segments(text, own).map((s, i, all) => {
              if (!s.ids.length) return <span key={i}>{s.text}</span>;
              // A comment's number goes after its last piece. It's drawn by CSS, so it isn't part of the text.
              const ends = s.ids.filter((id) => !all[i + 1]?.ids.includes(id)).map((id) => numbers.get(id));
              const top = byId.get(s.ids.at(-1)!)!;
              return (
                <mark
                  key={i}
                  data-n={ends.length ? ends.join(",") : undefined}
                  className={cn("cursor-pointer rounded-[2px] text-foreground data-[n]:after:ml-0.5 data-[n]:after:align-super data-[n]:after:text-[0.65em] data-[n]:after:font-semibold data-[n]:after:content-[attr(data-n)]", looks(top), active && s.ids.includes(active) && "ring-2 ring-ring")}
                  onClick={() => setActive((now) => (now === top.id ? null : top.id))}
                >
                  {s.text}
                </mark>
              );
            })}
          </p>
        ) : (
          <p className="text-muted-foreground">Left empty</p>
        )}
        {picked && canPick && (
          <Button
            type="button"
            size="sm"
            className="absolute z-10 shadow-md"
            style={{ top: picked.top, left: picked.left }}
            // Keeps the words selected until they're taken.
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              setWriting(picked);
              setPicked(null);
              window.getSelection()?.removeAllRanges();
            }}
          >
            <MessageSquarePlusIcon aria-hidden />
            Comment
          </Button>
        )}
      </div>
      {writing && desk && (
        <CommentForm
          key={`${writing.start}-${writing.end}`}
          initial={{ category: "facts", body: "" }}
          quote={writing.quote}
          saveLabel="Add comment"
          save={(draft) => desk.addComment({ ...draft, task_id: task.id, target, start_at: writing.start, end_at: writing.end, quote: writing.quote })}
          close={() => setWriting(null)}
        />
      )}
      {own.length > 0 && (
        <ul className="space-y-2">
          {own.map((c) => (
            <CommentItem key={c.id} comment={c} number={c.start_at === null ? null : numbers.get(c.id)!} active={active === c.id} />
          ))}
        </ul>
      )}
    </div>
  );
}
