import { CheckIcon, CircleIcon, Loader2Icon, TriangleAlertIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type RunItem = { key: string; label: string; state: "waiting" | "doing" | "done" | "failed"; message?: string; /** A button or link for this line. */ action?: React.ReactNode };

/** A long AI run, a line per part: gray while waiting, amber while it's being done, green when it's done. */
export function RunProgress({ items, label }: { items: RunItem[]; label: string }) {
  return (
    <ol className="space-y-1.5 rounded-lg border bg-card p-3" aria-label={label} aria-live="polite">
      {items.map((item) => (
        <li key={item.key} className="flex items-start gap-2.5 text-sm">
          {item.state === "done" ? (
            <CheckIcon className="mt-0.5 size-4 shrink-0 text-done" strokeWidth={3} aria-label="Done" />
          ) : item.state === "doing" ? (
            <Loader2Icon className="mt-0.5 size-4 shrink-0 animate-spin text-next" aria-label="Working on it" />
          ) : item.state === "failed" ? (
            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Didn't work" />
          ) : (
            <CircleIcon className="mt-0.5 size-4 shrink-0 text-later" aria-label="Waiting" />
          )}
          <span className="min-w-0 flex-1 wrap-anywhere">
            <span className={cn(item.state === "doing" && "font-medium", item.state === "waiting" && "text-muted-foreground")}>{item.label}</span>
            {item.message && <span className={cn("block text-xs", item.state === "failed" ? "text-destructive" : "text-muted-foreground")}>{item.message}</span>}
          </span>
          {item.action}
        </li>
      ))}
    </ol>
  );
}
