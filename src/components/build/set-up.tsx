"use client";

import { useState, useTransition } from "react";
import { Loader2Icon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import type { SetUpState } from "@/app/a/[agency]/admin/library/proposal-actions";
import { Button } from "@/components/ui/button";
import type { SetUpProgress } from "@/lib/library/propose";
import type { ActionState } from "@/lib/types";

/** Requests in a row that may finish no part before giving up. The first of a manual only reads its chapter list. */
const STUCK = 3;

/** Has AI read a document to the end, a few parts a request, saying how far it is. */
export async function runSetUp(next: (id: string) => Promise<SetUpState>, id: string, say: (doing: string) => void): Promise<ActionState> {
  let done = 0;
  for (let still = 0; still < STUCK; ) {
    const r = await next(id);
    if (!r.ok || r.finished) return r;
    still = (r.done ?? 0) > done ? 0 : still + 1;
    done = r.done ?? done;
    say(`Setting up: ${done} of ${r.total} parts read…`);
  }
  return { ok: false, message: "Some parts couldn't be read. Try again to carry on from where it stopped." };
}

/** Starts AI on a document that's uploaded but not set up from, or carries on with one it didn't finish. */
export function SetUpFrom({ id, title, progress, next }: { id: string; title: string; progress?: SetUpProgress; next: (id: string) => Promise<SetUpState> }) {
  const [pending, startTransition] = useTransition();
  const [doing, setDoing] = useState("Setting up…");
  const [error, setError] = useState<string | null>(null);
  const begun = !!progress && progress.done > 0;
  return (
    <div className="mt-2 space-y-1.5">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pending}
        aria-label={`${begun ? "Carry on setting up" : "Set up your library"} from ${title}`}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            setDoing(begun ? `Setting up: ${progress.done} of ${progress.total} parts read…` : "Setting up…");
            const result = await runSetUp(next, id, setDoing).catch((): ActionState => ({ ok: false, message: "The connection was lost. What was finished is saved." }));
            if (result.ok) toast.success(result.message ?? "Done.");
            else setError(result.message ?? "That didn't finish. Try again.");
          })
        }
      >
        {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
        {pending ? doing : begun ? "Carry on setting up" : "Set up from this"}
      </Button>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {pending
          ? "A long manual can take twenty minutes or more. Keep this page open."
          : begun
            ? `Elassan has read ${progress.done} of ${progress.total} parts.`
            : "Your categories, objectives, procedures and policy rules haven't been set up from this yet."}
      </p>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
