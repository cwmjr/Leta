import { cn } from "@/lib/utils";

/** How much of something is done, as a thin bar. Put the numbers in words next to it. */
export function ProgressBar({ value, max, label, className }: { value: number; max: number; label: string; className?: string }) {
  return (
    <div className={cn("h-1.5 overflow-hidden rounded-full bg-muted", className)} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <div className="h-full bg-primary transition-all" style={{ width: `${max ? (value / max) * 100 : 0}%` }} />
    </div>
  );
}
