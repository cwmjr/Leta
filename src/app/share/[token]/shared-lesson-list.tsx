"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2Icon, CircleDotIcon, CircleIcon } from "lucide-react";
import { ProgressBar } from "@/components/lesson/progress-bar";
import { readProgress } from "@/lib/share/progress";
import type { SharedLessonSummary } from "@/lib/share/types";

type Status = "Finished" | "Started" | "Not started";

/** A shared module's lessons, with the progress this browser remembers. */
export function SharedLessonList({ token, lessons, track }: { token: string; lessons: SharedLessonSummary[]; track: () => Promise<void> }) {
  const [status, setStatus] = useState<Record<string, Status>>({});
  const counted = useRef(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- storage is only readable after mount
    setStatus(
      Object.fromEntries(
        lessons.map((l) => {
          const p = readProgress(token.slice(0, 12), l.id);
          return [l.id, p?.completed ? "Finished" : p ? "Started" : "Not started"];
        }),
      ),
    );
    if (counted.current) return;
    counted.current = true;
    void track().catch(() => {});
  }, [token, lessons, track]);

  const done = lessons.filter((l) => status[l.id] === "Finished").length;
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <p className="text-sm text-muted-foreground">
          {done} of {lessons.length} lesson{lessons.length === 1 ? "" : "s"} finished
        </p>
        <ProgressBar value={done} max={lessons.length} label="Lessons finished" />
      </div>
      <ol className="divide-y rounded-xl border">
        {lessons.map((l, i) => {
          const now = status[l.id] ?? "Not started";
          const Icon = now === "Finished" ? CheckCircle2Icon : now === "Started" ? CircleDotIcon : CircleIcon;
          return (
            <li key={l.id} className="flex items-start gap-3 px-4 py-3">
              <Icon className={`mt-0.5 size-4 shrink-0 ${now === "Finished" ? "text-emerald-600" : "text-muted-foreground"}`} aria-label={now} />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-medium">
                  <Link href={`/share/${token}/${l.id}`} className="hover:underline">
                    {i + 1}. {l.title}
                  </Link>
                </p>
                {l.summary && <p className="text-sm text-muted-foreground">{l.summary}</p>}
              </div>
              {l.exercises > 0 && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {l.exercises} exercise{l.exercises === 1 ? "" : "s"}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
