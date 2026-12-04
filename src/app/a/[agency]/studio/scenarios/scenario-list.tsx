"use client";

import Link from "next/link";
import { Loader2Icon, SparklesIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { WriteStatus, useBatchWrite } from "@/components/studio/batch-write";
import { CheckBadge } from "@/components/studio/check-badge";
import { formatUsd } from "@/lib/ai/models";
import { CHECK_COST } from "@/lib/compliance/cost";
import type { CheckOverview } from "@/lib/compliance/types";
import { SCENARIO_COST } from "@/lib/scenarios/generate";
import { DIFFICULTY_LABELS, POOL_LABELS, type ScenarioDifficulty, type ScenarioPool } from "@/lib/scenarios/types";
import type { ActionState } from "@/lib/types";
import type { ScenarioWriteState } from "./actions";

export type ScenarioItem = {
  id: string;
  title: string;
  pool: ScenarioPool;
  difficulty: ScenarioDifficulty;
  live: boolean;
  /** Tasks in the draft, or null when there isn't one. */
  draftTasks: number | null;
  brief: string;
  /** How the checks of its versions stand. */
  checks: CheckOverview[];
};
type Props = {
  slug: string;
  groups: { id: string; name: string; scenarios: ScenarioItem[] }[];
  /** Missing when AI isn't connected, or for archived scenarios. */
  write?: (scenarioId: string) => Promise<ScenarioWriteState>;
  /** Checks what was just written against the law and policy. */
  check?: (scenarioId: string) => Promise<ActionState>;
};

const unwritten = (s: ScenarioItem) => !s.live && !s.draftTasks;

export function ScenarioList({ slug, groups, write, check }: Props) {
  const { progress, running, start, stop } = useBatchWrite(
    write &&
      (async (id) => {
        const written = await write(id);
        // A check that doesn't work isn't lost: it's done again when the scenario is published.
        if (written.ok) await check?.(id).catch(() => null);
        return written;
      }),
  );
  // Without a plan there's nothing to write from.
  const toWrite = groups.flatMap((g) => g.scenarios).filter((s) => unwritten(s) && s.brief);
  return (
    <div className="space-y-6">
      {write && (toWrite.length > 0 || running) && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
          <Button type="button" disabled={running} onClick={() => start(toWrite.map((s) => s.id))}>
            {running ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
            {running ? "Writing…" : toWrite.length === 1 ? "Write the planned scenario with AI" : `Write all ${toWrite.length} planned scenarios with AI`}
          </Button>
          {running && (
            <Button type="button" variant="outline" onClick={stop}>
              Stop after this one
            </Button>
          )}
          <p className="min-w-60 flex-1 text-xs text-muted-foreground" aria-live="polite">
            {running
              ? "Each takes three to six minutes, with its check against your law and policy. Keep this page open."
              : `About ${formatUsd((SCENARIO_COST + CHECK_COST) * toWrite.length)}, with a check of each against your law and policy. Read the plans first: that's what AI writes from. Everything stays a draft until someone publishes it.`}
          </p>
        </div>
      )}
      {groups.map((g) => (
        <section key={g.id} className="space-y-2" aria-label={g.name}>
          <h2 className="text-lg font-semibold">{g.name}</h2>
          <ul className="divide-y rounded-xl border">
            {g.scenarios.map((s) => (
              <li key={s.id} className="space-y-1 px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <div className="min-w-48 flex-1">
                    <Link href={`/a/${slug}/studio/scenarios/${s.id}`} className="font-medium hover:underline">
                      {s.title}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {POOL_LABELS[s.pool]} · {DIFFICULTY_LABELS[s.difficulty]}
                    </p>
                  </div>
                  {s.live && <Badge>Published</Badge>}
                  {!!s.draftTasks && <Badge variant="secondary">{s.live ? "Unpublished changes" : "Draft to review"}</Badge>}
                  {unwritten(s) && !progress[s.id] && <Badge variant="outline">Not written</Badge>}
                  <CheckBadge checks={s.checks} />
                </div>
                <WriteStatus progress={progress[s.id]} doing="Writing and checking…" />
                {s.brief && unwritten(s) && (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-xs text-muted-foreground">Plan</summary>
                    <p className="mt-1 whitespace-pre-line text-muted-foreground">{s.brief}</p>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
