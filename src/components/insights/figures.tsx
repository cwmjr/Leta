import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { GOOD, LEVEL_LABELS, count, levelOf, monthLabel, percentText } from "@/lib/insights/mastery";
import { cn } from "@/lib/utils";

// The pieces dashboards are made of. Every figure is there as text; the bars only help to compare.

export type StatItem = { label: string; value: React.ReactNode; note?: React.ReactNode; href?: string };

/** A row of headline numbers. */
export function Stats({ items, className }: { items: StatItem[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 gap-3 lg:grid-cols-4", className)}>
      {items.map((s) => (
        <div key={s.label} className="flex flex-col gap-0.5 rounded-xl border bg-card p-4">
          <dt className="text-sm text-muted-foreground">{s.label}</dt>
          <dd className="text-2xl font-semibold tracking-tight">
            {s.href ? (
              <Link href={s.href} className="hover:underline">
                {s.value}
              </Link>
            ) : (
              s.value
            )}
          </dd>
          {s.note && <dd className="text-xs text-muted-foreground">{s.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** A titled part of a dashboard. */
export function Panel({ id, title, note, children, className }: { id: string; title: string; note?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section aria-labelledby={`${id}-title`} className={cn("min-w-0 space-y-3 rounded-xl border bg-card p-4", className)}>
      <div className="space-y-0.5">
        <h2 id={`${id}-title`} className="font-semibold">
          {title}
        </h2>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </div>
      {children}
    </section>
  );
}

export type Meter = { id: string; label: React.ReactNode; percent: number; /** "3 tests" */ note?: string };

const BAR = { good: "bg-done", fair: "bg-next-fill", weak: "bg-destructive" } as const;

/** Shares of the points on one scale, with a mark where "good" starts. The bar is green, amber or red by level; "Needs work" says it in words too. */
export function Meters({ items, empty }: { items: Meter[]; empty: string }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-3">
      {items.map((m) => (
        <li key={m.id} className="space-y-1">
          <div className="flex items-baseline gap-3 text-sm">
            <span className="min-w-0 flex-1">{m.label}</span>
            {levelOf(m.percent) === "weak" && <Badge variant="destructive">{LEVEL_LABELS.weak}</Badge>}
            <span className="font-medium tabular-nums">{percentText(m.percent)}</span>
          </div>
          <div className="relative h-2 rounded-r-full bg-muted" aria-hidden>
            <div className={cn("h-full rounded-r-full", BAR[levelOf(m.percent)])} style={{ width: `${Math.max(m.percent, 0.5)}%` }} />
            <div className="absolute -inset-y-0.5 w-px bg-foreground/40" style={{ left: `${GOOD}%` }} />
          </div>
          {m.note && <p className="text-xs text-muted-foreground">{m.note}</p>}
        </li>
      ))}
    </ul>
  );
}

export type Column = { month: string; value: number | null; /** "78%" */ text: string; note?: string };

/** One value for each month, as columns with the value on top. `max` is the top of the scale. */
export function MonthColumns({ items, max, label }: { items: Column[]; max: number; label: string }) {
  return (
    <ol className="flex" aria-label={label}>
      {items.map((c) => (
        <li key={c.month} className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center">
          <div className="flex h-36 w-full flex-col items-center justify-end gap-1 border-b border-foreground/30 pt-5">
            <span className="text-xs font-medium tabular-nums">{c.value === null ? <span className="font-normal text-muted-foreground">None</span> : c.text}</span>
            {c.value !== null && <div className="w-6 max-w-full shrink-0 rounded-t bg-primary" style={{ height: `${max > 0 ? Math.max((c.value / max) * 80, 1) : 1}%` }} aria-hidden />}
          </div>
          <span className="text-xs text-muted-foreground">
            {monthLabel(c.month)}
            <span className="block text-[11px] leading-tight">{c.note ?? <>&nbsp;</>}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

const CELL: ((p: number) => string)[] = [
  (p) => (p >= 90 ? "bg-heat-5 text-white" : ""),
  (p) => (p >= GOOD ? "bg-heat-4 text-white" : ""),
  (p) => (p >= 60 ? "bg-heat-3 text-foreground" : ""),
  (p) => (p >= 40 ? "bg-heat-2 text-foreground" : ""),
  () => "bg-heat-1 text-foreground",
];
const heat = (percent: number) => CELL.map((c) => c(percent)).find(Boolean)!;

export type GridColumn = { id: string; short: string; title: string };
export type GridRow = { id: string; name: string; href: string; note?: string; cells: Record<string, number | undefined> };

/** People down the side, what's tested along the top, a share of the points in each cell. Darker is better. */
export function MasteryGrid({ caption, columns, rows }: { caption: string; columns: GridColumn[]; rows: GridRow[] }) {
  return (
    <div className="space-y-3">
      {/* Wide tables scroll on their own, so the keyboard has to be able to get to it. */}
      <div className="overflow-x-auto rounded-xl border outline-none focus-visible:ring-3 focus-visible:ring-ring/50" role="region" aria-label={caption} tabIndex={0}>
        <table className="w-full border-separate border-spacing-0.5 text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 min-w-40 bg-background px-3 py-2 text-left font-medium">
                Trainee
              </th>
              {columns.map((c) => (
                <th key={c.id} scope="col" className="min-w-14 px-1 py-2 text-center align-bottom text-xs font-medium text-muted-foreground">
                  <abbr title={c.title} className="no-underline">
                    {c.short}
                  </abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row" className="sticky left-0 z-10 bg-background px-3 py-1.5 text-left font-medium">
                  <Link href={r.href} className="hover:underline">
                    {r.name}
                  </Link>
                  {r.note && <span className="block text-xs font-normal text-muted-foreground">{r.note}</span>}
                </th>
                {columns.map((c) => {
                  const value = r.cells[c.id];
                  return value === undefined ? (
                    <td key={c.id} className="rounded bg-muted/50 text-center text-muted-foreground">
                      <span aria-hidden>·</span>
                      <span className="sr-only">Not tested</span>
                    </td>
                  ) : (
                    <td key={c.id} className={cn("rounded px-1 py-1.5 text-center text-xs font-medium tabular-nums", heat(value))} title={`${r.name}, ${c.title}: ${percentText(value)}`}>
                      {Math.round(value)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="What the shades mean">
        {[
          ["bg-heat-1", "under 40%"],
          ["bg-heat-2", "40 to 59%"],
          ["bg-heat-3", "60 to 79%"],
          ["bg-heat-4", "80 to 89%"],
          ["bg-heat-5", "90% and up"],
        ].map(([color, text]) => (
          <li key={color} className="flex items-center gap-1.5">
            <span className={cn("size-3 rounded-sm", color)} aria-hidden />
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}

export const tests = (n: number) => count(n, "test");
