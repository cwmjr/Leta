"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2Icon, RotateCcwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/forms/form-message";
import { Workspace } from "@/components/scenario/workspace";
import type { LessonForm } from "@/lib/learn/types";
import type { ActionState } from "@/lib/types";

type Props = Omit<React.ComponentProps<typeof Workspace>, "loadForm"> & { loadForm: (formId: string, versionId: string) => Promise<LessonForm | null> };

/** The workspace for an attempt that's being recorded. */
export function TestWorkspace({ handIn, loadForm, ...props }: Props) {
  const router = useRouter();
  return (
    <Workspace
      {...props}
      loadForm={(choice) => loadForm(choice.formId, choice.versionId)}
      handIn={async (work, rev) => {
        const result = await handIn(work, rev);
        if (result.ok) router.refresh();
        return result;
      }}
    />
  );
}

/** Runs something once when the page opens, with a way to try again. */
function RunOnce({ run, doing, failed }: { run: () => Promise<ActionState>; doing: string; failed: string }) {
  const router = useRouter();
  const [state, setState] = useState<ActionState>({ ok: false });
  const [pending, startTransition] = useTransition();
  const started = useRef(false);
  const go = () =>
    startTransition(async () => {
      try {
        const result = await run();
        setState(result);
        if (result.ok) router.refresh();
      } catch {
        setState({ ok: false, message: failed });
      }
    });
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    go();
  });
  const broken = !pending && !state.ok && !!state.message;
  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed px-6 py-14 text-center">
      {broken ? (
        <>
          <FormMessage state={state} />
          <Button type="button" variant="outline" size="sm" onClick={go}>
            <RotateCcwIcon aria-hidden />
            Try again
          </Button>
        </>
      ) : (
        <p role="status" className="flex items-center gap-2 text-sm">
          <Loader2Icon className="size-4 animate-spin" aria-hidden />
          {doing}
        </p>
      )}
    </div>
  );
}

export const TimeIsUp = ({ handIn }: { handIn: () => Promise<ActionState> }) => <RunOnce run={handIn} doing="Time's up. Handing in what you saved…" failed="It couldn't be handed in. Check your connection and try again." />;

export const ScoreItNow = ({ score }: { score: () => Promise<ActionState> }) => <RunOnce run={() => score()} doing="Scoring your work. This can take up to a minute…" failed="It couldn't be scored. Check your connection and try again." />;
