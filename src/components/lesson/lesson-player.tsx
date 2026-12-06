"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, useTransition } from "react";
import { CheckCircle2Icon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { SourceList } from "@/components/content/source-list";
import { BLOCK_LABELS, citableText, isInteractive, requiredBlocks, type Block } from "@/lib/learn/blocks";
import type { LessonLibrary, SavedAttempt } from "@/lib/learn/types";
import { citedRefs, type TutorSource } from "@/lib/tutor/refs";
import type { ActionState } from "@/lib/types";
import { LessonContext, LessonText } from "./context";
import { FormPracticeBlock, KnowledgeCheckBlock, WritingBlock, type SubmitState } from "./exercise-blocks";
import { ProgressBar } from "./progress-bar";
import { AuthorityBlock, ClipBlock, FormWalkthroughBlock, ProcedureBlock, WorkedExampleBlock } from "./reading-blocks";

type Props = {
  /** Null on a public link. */
  slug: string | null;
  blocks: Block[];
  library: LessonLibrary;
  sources: TutorSource[];
  attempts: Record<string, SavedAttempt>;
  /** Exercises passed at any time. */
  passed: string[];
  completed: boolean;
  submit: (blockId: string, input: unknown) => Promise<SubmitState>;
  /** Missing when staff are trying out a draft: there's nothing to record. */
  complete?: () => Promise<ActionState>;
  next?: { href: string; label: string };
  /** The signed-in member's id, to keep their unfinished writing in this browser. Left out in a preview. */
  userId?: string;
};

function BlockBody({ block, saved, submit }: { block: Block; saved?: SavedAttempt; submit: (input: unknown) => Promise<SubmitState> }) {
  switch (block.type) {
    case "text":
      return <LessonText text={block.body} />;
    case "authority":
      return <AuthorityBlock block={block} />;
    case "worked_example":
      return <WorkedExampleBlock block={block} />;
    case "procedure":
      return <ProcedureBlock block={block} />;
    case "clip":
      return <ClipBlock block={block} />;
    case "form_walkthrough":
      return <FormWalkthroughBlock block={block} />;
    case "knowledge_check":
      return <KnowledgeCheckBlock block={block} saved={saved} submit={submit} />;
    case "practice":
    case "fix_it":
      return <WritingBlock block={block} saved={saved} submit={submit} />;
    case "form_practice":
      return <FormPracticeBlock block={block} saved={saved} submit={submit} />;
  }
}

/** A lesson as trainees work through it. Staff see the same thing when they preview a draft. */
export function LessonPlayer({ slug, blocks, library, sources, attempts, passed: initiallyPassed, completed: initiallyCompleted, submit, complete, next, userId }: Props) {
  const router = useRouter();
  const [passed, setPassed] = useState<ReadonlySet<string>>(() => new Set(initiallyPassed));
  const [completed, setCompleted] = useState(initiallyCompleted);
  const [pending, startTransition] = useTransition();

  const anchorFor = useCallback((ref: string) => `source-${ref.replace(":", "-")}`, []);
  const context = useMemo(() => {
    const order = citedRefs(citableText(blocks));
    return { slug, library, sources: new Map(sources.map((s) => [s.ref, s])), order, anchorFor, draftsFor: userId ?? null };
  }, [slug, library, sources, blocks, anchorFor, userId]);
  const cited = context.order.flatMap((ref, i) => {
    const source = context.sources.get(ref);
    return source ? [{ number: i + 1, source }] : [];
  });

  const exercises = requiredBlocks(blocks);
  const done = exercises.filter((b) => passed.has(b.id)).length;
  const nextExercise = exercises.find((b) => !passed.has(b.id));
  const hasAttempt = done > 0 || Object.keys(attempts).length > 0;
  const continueAt = nextExercise ? `#block-${nextExercise.id}` : complete ? "#lesson-finish" : null;

  return (
    <LessonContext value={context}>
      <div className="max-w-4xl space-y-10">
        {exercises.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
              <span>
                {done} of {exercises.length} exercise{exercises.length === 1 ? "" : "s"} done
              </span>
              {completed && <span>Lesson finished</span>}
              {!completed && hasAttempt && continueAt && (
                <a href={continueAt} className="font-medium text-primary underline underline-offset-4">
                  {nextExercise ? "Continue where you left off" : "Go to lesson completion"}
                </a>
              )}
            </div>
            <ProgressBar value={done} max={exercises.length} label="Exercises done" />
            {exercises.length > 1 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground">Jump to an Exercise</summary>
                <ul className="mt-2 space-y-1">
                  {exercises.map((exercise) => (
                    <li key={exercise.id}>
                      <a href={`#block-${exercise.id}`} className="underline underline-offset-4">
                        {exercise.title || BLOCK_LABELS[exercise.type]}
                      </a>
                      {passed.has(exercise.id) && <span className="ml-2 text-muted-foreground">Done</span>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        {blocks.map((block) => (
          <section key={block.id} id={`block-${block.id}`} aria-label={block.title || BLOCK_LABELS[block.type]} tabIndex={-1} className="scroll-mt-28 xl:scroll-mt-20 space-y-3">
            {(block.title || isInteractive(block.type)) && (
              <header className="space-y-0.5">
                {isInteractive(block.type) && (
                  <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    {BLOCK_LABELS[block.type]}
                    {passed.has(block.id) && <CheckCircle2Icon className="size-3.5 text-emerald-600" aria-label="Done" />}
                  </p>
                )}
                {block.title && <h2 className="text-lg font-semibold">{block.title}</h2>}
              </header>
            )}
            <BlockBody
              block={block}
              saved={attempts[block.id]}
              submit={async (input) => {
                const state = await submit(block.id, input);
                if (state.ok && state.passed) setPassed((p) => new Set(p).add(block.id));
                return state;
              }}
            />
          </section>
        ))}

        {cited.length > 0 && (
          <section aria-labelledby="sources-title" className="space-y-2">
            <h2 id="sources-title" className="text-sm font-medium text-muted-foreground">
              Sources
            </h2>
            <SourceList slug={slug} items={cited} anchorFor={anchorFor} />
          </section>
        )}

        {complete && (
          <div id="lesson-finish" tabIndex={-1} className="flex scroll-mt-28 flex-wrap items-center gap-3 border-t pt-6">
            {completed ? (
              <>
                <p className="flex items-center gap-2 text-sm font-medium">
                  <CheckCircle2Icon className="size-4 text-emerald-600" aria-hidden />
                  You&apos;ve finished this lesson.
                </p>
                {next && (
                  <Link href={next.href} className={buttonVariants({})}>
                    {next.label}
                  </Link>
                )}
              </>
            ) : (
              <>
                <Button
                  disabled={pending || done < exercises.length}
                  onClick={() =>
                    startTransition(async () => {
                      const result = await complete();
                    if (!result.ok) {
                      toast.error(result.message ?? "That didn't work.");
                      return;
                    }
                    setCompleted(true);
                    if (next) router.push(next.href);
                    })
                  }
                >
                  {pending && <Loader2Icon className="animate-spin" aria-hidden />}
                  {next ? "Finish and continue" : "Finish lesson"}
                </Button>
                {done < exercises.length && (
                  <a href={continueAt ?? "#lesson-finish"} className="text-sm text-muted-foreground underline underline-offset-4">
                    Go to the next unfinished exercise
                  </a>
                )}
              </>
            )}
          </div>
        )}
        <p className="text-xs text-muted-foreground">Training aid, not legal advice. Confirm the law with your legal advisor or prosecutor.</p>
      </div>
    </LessonContext>
  );
}
