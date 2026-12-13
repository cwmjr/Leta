import { cn } from "@/lib/utils";
import { SplitFrameMark } from "./split-frame";

/**
 * The Split Frame lockup: the symbol, then ELASSAN in tracked Space Grotesk capitals. `light` is for dark grounds (the
 * navy menu, the public hero): a Brass mark and Paper letters. `dark` is for light grounds: Navy on Paper. Its colors
 * are the brand's own, never `--primary`, which an agency's color can change.
 */
export function Logo({ className, tone = "dark" }: { className?: string; tone?: "dark" | "light" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[0.6em] font-display text-base leading-none font-medium tracking-[0.2em] uppercase",
        tone === "light" ? "text-brand-paper" : "text-brand-navy",
        className,
      )}
    >
      <SplitFrameMark className={tone === "light" ? "text-brand-brass" : undefined} />
      {/* The tracking also follows the last letter; the negative margin takes it back, so the lockup stays even. */}
      <span className="-mr-[0.2em]">Elassan</span>
    </span>
  );
}
