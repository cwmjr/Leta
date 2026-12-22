"use client";

import { isUnavailable } from "@/lib/unavailable";
import { useRef, useState } from "react";
import { CheckIcon, Loader2Icon, TriangleAlertIcon } from "lucide-react";
import type { ActionState } from "@/lib/types";

export type WriteProgress = { state: "waiting" | "writing" | "done" | "failed"; message?: string; notes?: number };

/**
 * Has AI write or check several things one after another, driven from this page, so each is saved as it's finished
 * and the rest can be stopped.
 */
export function useBatchWrite(write: ((id: string) => Promise<ActionState & { notes?: string[] }>) | undefined) {
  const [progress, setProgress] = useState<Record<string, WriteProgress>>({});
  const [running, setRunning] = useState(false);
  const stopped = useRef(false);

  const start = async (ids: string[]) => {
    if (!write) return;
    stopped.current = false;
    setRunning(true);
    setProgress(Object.fromEntries(ids.map((id) => [id, { state: "waiting" }])));
    for (const id of ids) {
      if (stopped.current) break;
      const set = (p: WriteProgress) => setProgress((all) => ({ ...all, [id]: p }));
      set({ state: "writing" });
      try {
        const result = await write(id);
        set(result.ok ? { state: "done", notes: result.notes?.length } : { state: "failed", message: result.message ?? "That didn't work." });
        // An empty budget or a missing connection would fail the others too.
        if (!result.ok && isUnavailable(result.message)) break;
      } catch {
        set({ state: "failed", message: "The connection was lost while this was being written. Reload the page to see whether it was saved." });
        break;
      }
    }
    setProgress((all) => Object.fromEntries(Object.entries(all).filter(([, p]) => p.state !== "waiting")));
    setRunning(false);
  };
  return {
    progress,
    running,
    start,
    stop: () => {
      stopped.current = true;
    },
  };
}

export function WriteStatus({ progress: p, doing = "Writing…", done = "Written" }: { progress: WriteProgress | undefined; doing?: string; done?: string }) {
  if (!p) return null;
  return (
    <p role="status" className={`flex items-center gap-1.5 text-xs ${p.state === "failed" ? "text-destructive" : "text-muted-foreground"}`}>
      {p.state === "waiting" && "Waiting"}
      {p.state === "writing" && (
        <>
          <Loader2Icon className="size-3.5 animate-spin" aria-hidden /> {doing}
        </>
      )}
      {p.state === "done" && (
        <>
          <CheckIcon className="size-3.5 text-emerald-600" aria-hidden /> {done}
          {p.notes ? `, with ${p.notes} ${p.notes === 1 ? "note" : "notes"} for you to read` : ""}
        </>
      )}
      {p.state === "failed" && (
        <>
          <TriangleAlertIcon className="size-3.5 shrink-0" aria-hidden /> {p.message}
        </>
      )}
    </p>
  );
}
