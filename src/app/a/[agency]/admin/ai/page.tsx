import type { Metadata } from "next";
import { Suspense } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AiUsage } from "@/components/insights/ai-usage";
import { Panel, Stats } from "@/components/insights/figures";
import { ProgressBar } from "@/components/lesson/progress-bar";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { formatUsd } from "@/lib/ai/models";
import { getMonthSpend } from "@/lib/ai/usage";
import { budgetState, lastMonths, percentText } from "@/lib/insights/mastery";
import { getAiUsage } from "@/lib/insights/store";
import { peopleNames } from "@/lib/scenarios/store";
import { requireMembership } from "@/lib/tenant/guards";
import { nowIso } from "@/lib/time";

export const metadata: Metadata = { title: "AI use" };

export default function AiPage({ params }: PageProps<"/a/[agency]/admin/ai">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<PageProps<"/a/[agency]/admin/ai">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const now = nowIso();
  const [report, spent] = await Promise.all([getAiUsage(agency.id), getMonthSpend(agency.id)]);
  const people = report.people ?? [];
  const names = await peopleNames(people.map((p) => p.id));
  const budget = Number(agency.ai_monthly_budget_usd);
  const state = budgetState(spent, budget);
  const before = report.months.find((m) => m.month === lastMonths(now, 2)[0]);
  return (
    <>
      <PageHeader title="AI use" description="What AI features were used for and what they cost. Your platform administrator sets the budget." />
      <div className="space-y-6">
        <div className="space-y-2 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-medium">
              {formatUsd(spent)} of {formatUsd(budget)} this month
            </p>
            <p className="text-sm text-muted-foreground">{budget > 0 ? percentText((spent / budget) * 100) : "No budget"}</p>
          </div>
          <ProgressBar value={Math.min(spent, budget)} max={budget} label="AI budget used this month" />
          <p className="text-sm text-muted-foreground">
            {state === "out"
              ? "It's used up. Writing, checks, the tutor and feedback are off until next month, or until the budget is raised. Everything else keeps working: tests are scored where the answers decide it, and people review the rest."
              : state === "near"
                ? "It's almost used up. A run that would go over is refused, and everything else keeps working."
                : "A run that would go over the budget is refused before it starts."}
          </p>
        </div>
        <Stats
          className="grid-cols-1 sm:grid-cols-3 lg:grid-cols-3"
          items={[
            { label: "Left this month", value: formatUsd(Math.max(0, budget - spent)) },
            { label: "Last month", value: formatUsd(Number(before?.cost ?? 0)) },
            { label: "People using it this month", value: String(people.filter((p) => p.id).length) },
          ]}
        />
        <AiUsage report={report} now={now} />
        {people.length > 0 && (
          <Panel id="ai-people" title="This month, by person" note="Up to 25, the highest first.">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Person</TableHead>
                  <TableHead className="text-right">AI calls</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {people.map((p) => (
                  <TableRow key={p.id ?? "server"}>
                    <TableCell className="whitespace-normal">{p.id ? (names.get(p.id) ?? "Someone who has left") : "Elassan itself, such as checks after a source changed"}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.calls.toLocaleString("en-US")}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatUsd(Number(p.cost))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>
        )}
      </div>
    </>
  );
}
