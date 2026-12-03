"use client";

import { useEffect, useRef, useState } from "react";
import type { Block } from "@/lib/learn/blocks";
import type { LessonLibrary, SavedAttempt } from "@/lib/learn/types";
import { readProgress, writeProgress, type SharedProgress } from "@/lib/share/progress";
import type { TutorSource } from "@/lib/tutor/refs";
import type { SubmitState } from "./exercise-blocks";
import { LessonPlayer } from "./lesson-player";

type Props = {
  /** Names this link's progress in the browser. */
  linkKey: string;
  lessonId: string;
  blocks: Block[];
  library: LessonLibrary;
  sources: TutorSource[];
  submit: (blockId: string, input: unknown) => Promise<SubmitState>;
  track: (kind: "view" | "lesson_complete") => Promise<void>;
  next?: { href: string; label: string };
};

const NOTHING: SharedProgress = { attempts: {}, passed: [], completed: false };

/** A lesson for someone who isn't signed in. Their work is kept only in their own browser. */
export function SharedLesson({ linkKey, lessonId, blocks, library, sources, submit, track, next }: Props) {
  // Null until the browser's copy has been read, so the player starts once, from the right place.
  const [start, setStart] = useState<SharedProgress | null>(null);
  const progress = useRef<SharedProgress>(NOTHING);
  const counted = useRef(false);

  useEffect(() => {
    progress.current = readProgress(linkKey, lessonId) ?? NOTHING;
    setStart(progress.current);
  }, [linkKey, lessonId]);
  useEffect(() => {
    if (counted.current) return;
    counted.current = true;
    void track("view").catch(() => {});
  }, [track]);

  const keep = (change: Partial<SharedProgress>) => {
    progress.current = { ...progress.current, ...change };
    writeProgress(linkKey, lessonId, progress.current);
  };

  return (
    <LessonPlayer
      key={start ? "ready" : "reading"}
      slug={null}
      blocks={blocks}
      library={library}
      sources={sources}
      attempts={start?.attempts ?? {}}
      passed={start?.passed ?? []}
      completed={start?.completed ?? false}
      submit={async (blockId, input) => {
        const state = await submit(blockId, input);
        if (state.ok && state.result) {
          const saved: SavedAttempt = { response: input, result: state.result, passed: state.passed ?? false };
          const { attempts, passed } = progress.current;
          keep({ attempts: { ...attempts, [blockId]: saved }, passed: saved.passed ? [...new Set([...passed, blockId])] : passed });
        }
        return state;
      }}
      complete={async () => {
        keep({ completed: true });
        void track("lesson_complete").catch(() => {});
        return { ok: true };
      }}
      next={next}
    />
  );
}
