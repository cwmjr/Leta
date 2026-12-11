"use client";

import Link from "next/link";
import { useRef } from "react";
import { Loader2Icon, PlusIcon, SendIcon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { useConfirm } from "@/components/ui/confirm";
import { useActionForm } from "@/components/forms/use-action-form";
import { WriteStatus, useBatchWrite } from "@/components/studio/batch-write";
import { CheckBadge } from "@/components/studio/check-badge";
import { formatUsd } from "@/lib/ai/models";
import { CHECK_COST } from "@/lib/compliance/cost";
import type { PublishState } from "@/lib/compliance/gate";
import type { CheckOverview } from "@/lib/compliance/types";
import { LESSON_COST } from "@/lib/learn/generate";
import type { ActionState } from "@/lib/types";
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
const hasDraft = (l: LessonRow) => !l.archived && !!l.draftBlocks;
/** Its draft was checked against the law and policy as it is now, so publishing won't run a check first. */
const draftChecked = (l: LessonRow) => l.checks.some((c) => c.version_status === "draft" && c.check_id && !c.outdated_by);

/** Publishing a module's drafts together. Missing for people who may not publish. */
export type PublishAll = {
  lesson: (lessonId: string) => Promise<PublishState>;
  /** Checks a draft against the law and policy before it's published. Missing when AI isn't connected. */
  check?: (lessonId: string) => Promise<ActionState>;
  /** Publishes the module itself afterwards. Missing when it already is. */
  module?: () => Promise<ActionState>;
};

type Props = {
  slug: string;
  lessons: LessonRow[];
  reorder: (ids: string[]) => Promise<ActionState>;
  /** Missing when AI isn't connected. */
  write?: (lessonId: string) => Promise<WriteState>;
  /** Checks what was just written against the law and policy. */
  check: (lessonId: string) => Promise<ActionState>;
  publish?: PublishAll;
};

export function LessonList({ slug, lessons, reorder, write, check, publish }: Props) {
  const { ordered, move, pending } = useOrder(lessons, reorder);
  const ask = useConfirm();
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

  // Each draft the way its own page publishes it: checked first if it hasn't been, and left as a draft when
  // something serious is open, since only a person can decide about that.
  const publishedNow = useRef(0);
  const publishing = useBatchWrite(
    publish &&
      (async (id) => {
        let result = await publish.lesson(id);
        if (!result.ok && result.needs === "check" && publish.check) {
          const checked = await publish.check(id);
          if (!checked.ok) return { ok: false, message: `${checked.message ?? "It couldn't be checked against your law and policy."} Open it to publish it with a reason.` };
          result = await publish.lesson(id);
        }
        if (result.ok) {
          publishedNow.current++;
          return { ok: true };
        }
        return { ok: false, message: result.needs === "reason" ? `${result.message} Open the lesson to decide.` : (result.message ?? "It couldn't be published. Open it to see why.") };
      }),
  );
  const toPublish = ordered.filter(hasDraft);
  const unchecked = toPublish.filter((l) => !draftChecked(l)).length;
  const publishingAt = ordered.findIndex((l) => publishing.progress[l.id]?.state === "writing");
  const busy = running || publishing.running;
  const lessonsWord = (n: number) => (n === 1 ? "1 lesson" : `${n} lessons`);

  const publishAll = async () => {
    if (!publish) return;
    const n = toPublish.length;
    const sure = await ask({
      title: `Publish ${publish.module ? "the Module and " : ""}${n === 1 ? "1 Lesson" : `${n} Lessons`}?`,
      body: [
        publish.module ? "Trainees will see the module and its published lessons." : "Trainees will see the new versions.",
        unchecked && publish.check ? `${unchecked === 1 ? "One hasn't" : `${unchecked} haven't`} been checked against your law and policy yet, so ${unchecked === 1 ? "it's" : "they're"} checked first (about ${formatUsd(CHECK_COST * unchecked)}).` : "",
        "A lesson with a serious finding stays a draft for you to open and decide.",
      ]
        .filter(Boolean)
        .join(" "),
      confirm: publish.module ? "Publish module" : "Publish lessons",
    });
    if (!sure) return;
    publishedNow.current = 0;
    await publishing.start(toPublish.map((l) => l.id));
    const done = publishedNow.current;
    const left = n - done;
    const stillDraft = left ? ` ${lessonsWord(left)} stayed ${left === 1 ? "a draft" : "drafts"}: see why below.` : "";
    if (publish.module && (done > 0 || ordered.some((l) => l.live && !l.archived))) {
      const result = await publish.module();
      if (result.ok) toast.success(`Published the module${done ? ` and ${lessonsWord(done)}` : ""}.${stillDraft}`);
      else toast.error(result.message ?? "The lessons are published, but the module couldn't be. Try Publish module again.");
    } else if (done) toast.success(`Published ${lessonsWord(done)}.${stillDraft}`);
    else toast.error(`Nothing was published.${stillDraft}`);
  };

  return (
    <div className="space-y-3">
      {publish && (toPublish.length > 0 || publishing.running) && !running && (
        <div id="publish-all" className="flex scroll-mt-24 flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
          <Button type="button" disabled={publishing.running} onClick={publishAll}>
            {publishing.running ? <Loader2Icon className="animate-spin" aria-hidden /> : <SendIcon aria-hidden />}
            {publishing.running
              ? `Publishing lesson ${publishingAt + 1}…`
              : publish.module
                ? `Publish the module and ${toPublish.length === 1 ? "its lesson" : `its ${toPublish.length} lessons`}`
                : toPublish.length === 1
                  ? "Publish the draft"
                  : `Publish all ${toPublish.length} drafts`}
          </Button>
          {publishing.running && (
            <Button type="button" variant="outline" onClick={publishing.stop}>
              Stop after this one
            </Button>
          )}
          <p className="min-w-60 flex-1 text-xs text-muted-foreground" aria-live="polite">
            {publishing.running
              ? "Keep this page open. A lesson that hasn't been checked against your law and policy takes a minute or two."
              : "Read each lesson first: open it from the list. Each is checked against your law and policy as it's published, and one with a serious finding stays a draft for you to decide."}
          </p>
        </div>
      )}
      {write && (toWrite.length > 0 || running) && !publishing.running && (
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
                  <OrderButtons index={i} count={ordered.length} label={l.title} move={move} disabled={pending || busy} />
                </div>
                <WriteStatus progress={p} doing="Writing and checking…" />
                <WriteStatus progress={publishing.progress[l.id]} doing="Checking and publishing…" done="Published" />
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
  const [state, form] = useActionForm(create);
  return (
    <form {...form} className="space-y-2">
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
