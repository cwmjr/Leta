import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MonthColumns, Panel } from "@/components/insights/figures";
import { formatUsd } from "@/lib/ai/models";
import { byMonth, count, spendingByFeature } from "@/lib/insights/mastery";
import type { AiUsageReport } from "@/lib/insights/types";

/** Where AI spending went: six months as columns, and this month by what it was for. */
export function AiUsage({ report, now }: { report: AiUsageReport; now: string }) {
  const months = byMonth(report.months, now);
  const features = spendingByFeature(report.features);
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <Panel id="ai-months" title="By month">
        <MonthColumns
          label="AI spending by month"
          max={Math.max(...months.map((m) => Number(m.entry?.cost ?? 0)))}
          items={months.map(({ month, entry }) => ({ month, value: entry ? Number(entry.cost) : null, text: entry ? formatUsd(Number(entry.cost)) : "", note: entry ? count(entry.calls, "call") : undefined }))}
        />
      </Panel>
      <Panel id="ai-features" title="This month, by what it was for">
        {features.length === 0 ? (
          <p className="text-sm text-muted-foreground">AI hasn&apos;t been used this month.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>For</TableHead>
                <TableHead className="text-right">AI calls</TableHead>
                <TableHead className="text-right">Cost</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {features.map((f) => (
                <TableRow key={f.label}>
                  <TableCell className="whitespace-normal">{f.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{f.calls.toLocaleString("en-US")}</TableCell>
                  <TableCell className="text-right tabular-nums">{f.calls && f.cost < 0.01 ? "under 1¢" : formatUsd(f.cost)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
    </div>
  );
}
