"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2Icon, ShieldCheckIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LocalDate } from "@/components/shell/local-date";
import { WriteStatus, useBatchWrite } from "@/components/studio/batch-write";
import { formatUsd } from "@/lib/ai/models";
import { CHECK_COST } from "@/lib/compliance/cost";
import { SEVERITIES, SEVERITY_LABELS, type CheckOverview } from "@/lib/compliance/types";
import type { ActionState } from "@/lib/types";

export type CheckGroup = { id: string; title: string; note: string; items: CheckOverview[]; /** Offered to be checked now. */ due: boolean; folded?: boolean };

type Props = {
  slug: string;
  groups: CheckGroup[];
  /** Missing when AI isn't connected. */
  check?: (kind: CheckOverview["kind"], versionId: string) => Promise<ActionState>;
  refresh: () => Promise<void>;
};

const link = (slug: string, o: CheckOverview) => `/a/${slug}/studio/${o.kind === "lesson" ? "lessons" : "scenarios"}/${o.content_id}#compliance`;

export function ComplianceList({ slug, groups, check, refresh }: Props) {
  const router = useRouter();
  const kinds = new Map(groups.flatMap((g) => g.items.map((i) => [i.version_id, i.kind] as const)));
  const { progress, running, start, stop } = useBatchWrite(check && ((versionId) => check(kinds.get(versionId) ?? "lesson", versionId)));
  const due = groups.filter((g) => g.due).flatMap((g) => g.items.filter((o) => !o.running));
  const done = Object.values(progress).filter((p) => p.state === "done" || p.state === "failed").length;
  const total = Object.keys(progress).length;

  const run = async () => {
    await start(due.map((o) => o.version_id));
    await refresh();
    router.refresh();
  };
  return (
    <div className="space-y-8">
      {check && (due.length > 0 || running) && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
          <Button type="button" disabled={running} onClick={() => void run()}>
            {running ? <Loader2Icon className="animate-spin" aria-hidden /> : <ShieldCheckIcon aria-hidden />}
            {running ? `Checking ${Math.min(done + 1, total)} of ${total}…` : due.length === 1 ? "Check it now" : `Check all ${due.length} now`}
          </Button>
          {running && (
            <Button type="button" variant="outline" onClick={stop}>
              Stop after this one
            </Button>
          )}
          <p className="min-w-60 flex-1 text-xs text-muted-foreground" aria-live="polite">
            {running ? "Each takes one to two minutes. Keep this page open." : `About ${formatUsd(CHECK_COST * due.length)}. Everything published that hasn't been checked, or whose sources changed.`}
          </p>
        </div>
      )}
      {groups
        .filter((g) => g.items.length > 0)
        .map((g) => {
          const list = (
            <ul className="divide-y rounded-xl border">
              {g.items.map((o) => (
                <li key={o.version_id} className="space-y-1 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <div className="min-w-full flex-1 sm:min-w-48">
                      <Link href={link(slug, o)} className="font-medium hover:underline">
                        {o.title}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {o.kind === "lesson" ? `Lesson in ${o.module_title}` : "Scenario"}
                        {o.version_status === "draft" && " · draft"}
                        {o.outdated_by && ` · ${o.outdated_by}`}
                      </p>
                    </div>
                    {SEVERITIES.map((s) =>
                      o[s] > 0 ? (
                        <Badge key={s} variant={s === "high" ? "destructive" : "outline"}>
                          {o[s]} {SEVERITY_LABELS[s].toLowerCase()}
                        </Badge>
                      ) : null,
                    )}
                    <span className="ml-auto text-right text-xs text-muted-foreground sm:w-28">{o.checked_at ? <LocalDate value={o.checked_at} /> : "Never"}</span>
                  </div>
                  {o.last_error && !progress[o.version_id] && <p className="text-xs text-destructive">The last try didn&apos;t work: {o.last_error}</p>}
                  {o.running && !progress[o.version_id] && <p className="text-xs text-muted-foreground">It&apos;s being checked now.</p>}
                  <WriteStatus progress={progress[o.version_id]} doing="Checking…" done="Checked" />
                </li>
              ))}
            </ul>
          );
          return g.folded ? (
            <details key={g.id}>
              <summary className="cursor-pointer text-sm font-medium">
                {g.title} ({g.items.length})
              </summary>
              <div className="mt-3">{list}</div>
            </details>
          ) : (
            <section key={g.id} aria-labelledby={`group-${g.id}`} className="space-y-2">
              <div>
                <h2 id={`group-${g.id}`} className="text-lg font-semibold">
                  {g.title} ({g.items.length})
                </h2>
                {g.note && <p className="text-sm text-muted-foreground">{g.note}</p>}
              </div>
              {list}
            </section>
          );
        })}
    </div>
  );
}
