import { cn } from "@/lib/utils";

/**
 * The Split Frame symbol: two brackets, the second the first turned half a turn, with a gap between them. Drawn from
 * the brand profile's reference on a 300 × 240 grid: strokes 54, gaps 34. It takes the text color (`currentColor`),
 * so a parent picks Brass, Navy or Paper. Sized in `em` by default, so it follows the type it sits beside.
 */
export function SplitFrameMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 300 240" className={cn("h-[1.15em] w-auto shrink-0", className)} fill="currentColor" aria-hidden focusable="false">
      <path d="M0 0H212V54H54V186H0Z" />
      <path d="M300 240H88V186H246V54H300Z" />
    </svg>
  );
}
