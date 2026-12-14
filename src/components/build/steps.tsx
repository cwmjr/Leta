import Link from "next/link";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import type { BuildStep, StepState } from "@/lib/build/steps";
import { cn } from "@/lib/utils";

const STATE_LABELS: Record<StepState, string> = { done: "Done", next: "Do this next", later: "Later", optional: "Optional" };

/** A step's number in a circle, colored by where it stands: green done, amber next, gray for later. */
export function StepMark({ n, state, size = "md" }: { n: number; state: StepState; size?: "sm" | "md" }) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-semibold tabular-nums",
        size === "md" ? "size-9 text-sm" : "size-6 text-xs",
        state === "done" && "bg-done text-white",
        state === "next" && "bg-next-fill text-amber-950 ring-4 ring-next-fill/30",
        state === "later" && "bg-card text-later ring-1 ring-border",
        state === "optional" && "border-2 border-dashed border-later/50 bg-card text-later",
      )}
      aria-hidden
    >
      {state === "done" ? <CheckIcon className={size === "md" ? "size-4" : "size-3.5"} strokeWidth={3} /> : n}
    </span>
  );
}

/** The Build page: each step as a card, in order, with what's in it and one button. */
export function BuildStepList({ base, steps }: { base: string; steps: BuildStep[] }) {
  return (
    <ol className="space-y-3">
      {steps.map((s, i) => (
        <li key={s.key}>
          <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border bg-card p-4 sm:p-5", s.state === "next" && "border-next-fill ring-2 ring-next-fill/30")}>
            <StepMark n={i + 1} state={s.state} />
            <div className="min-w-56 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <h2 className="text-base font-semibold">{s.title}</h2>
                <span className={cn("text-xs font-medium", s.state === "done" && "text-done", s.state === "next" && "text-next", (s.state === "later" || s.state === "optional") && "text-later")}>{STATE_LABELS[s.state]}</span>
              </div>
              <p className="text-sm text-muted-foreground">{s.about}</p>
              {s.summary && <p className="text-sm font-medium text-foreground/80">{s.summary}</p>}
            </div>
            <Link href={`${base}${s.path}`} className={buttonVariants({ variant: s.state === "next" ? "default" : "outline" })}>
              {s.state === "next" ? (s.summary ? "Continue" : "Start") : "Open"}
              <span className="sr-only">: {s.title}</span>
              <ArrowRightIcon aria-hidden />
            </Link>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The steps that fill the library, smaller, for once there's enough in it to make lessons: what's there, and what's next. */
export function LibrarySteps({ base, steps }: { base: string; steps: BuildStep[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {steps.map((s, i) => (
        <li key={s.key}>
          <Link href={`${base}${s.path}`} className={cn("flex h-full items-center gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-ring", s.state === "next" && "border-next-fill ring-2 ring-next-fill/30")}>
            <StepMark n={i + 1} state={s.state} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">
                {s.title}
                <span className="sr-only"> ({STATE_LABELS[s.state]})</span>
              </span>
              <span className={cn("block text-xs", s.state === "next" ? "font-medium text-next" : "text-muted-foreground")}>{s.summary ?? (s.state === "next" ? "Do this next" : s.state === "optional" ? "Optional" : "None yet")}</span>
            </span>
            <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Across the top of a step's page: every step, this one picked out, each a link. */
export function StepBar({ base, steps, current }: { base: string; steps: BuildStep[]; current: BuildStep["key"] }) {
  return (
    <nav aria-label="Build steps" className="mb-6 space-y-3">
      <Link href={`${base}/build`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground hover:underline">
        <ArrowLeftIcon className="size-4" aria-hidden />
        All steps
      </Link>
      <ol className="flex flex-wrap gap-2">
        {steps.map((s, i) => {
          const here = s.key === current;
          return (
            <li key={s.key}>
              <Link
                href={`${base}${s.path}`}
                aria-current={here ? "step" : undefined}
                className={cn("flex items-center gap-2 rounded-full py-1 pr-3 pl-1 text-sm transition-colors", here ? "bg-card font-medium shadow-sm ring-1 ring-border" : "text-muted-foreground hover:bg-card/70 hover:text-foreground")}
              >
                <StepMark n={i + 1} state={s.state} size="sm" />
                {s.title}
                <span className="sr-only">({STATE_LABELS[s.state]})</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** At the bottom of a step's page: on to the next step, or back to them all after the last. */
export function NextStep({ base, steps, current }: { base: string; steps: BuildStep[]; current: BuildStep["key"] }) {
  const at = steps.findIndex((s) => s.key === current);
  const next = steps[at + 1];
  return (
    <div className="mt-10 flex justify-end border-t pt-6">
      <Link href={`${base}${next ? next.path : "/build"}`} className={buttonVariants({ size: "lg" })}>
        {next ? `Next: ${next.title}` : "Back to all steps"}
        <ArrowRightIcon aria-hidden />
      </Link>
    </div>
  );
}

/** A white card with a heading, for the parts of a step's page. */
export function StepCard({ title, note, children, id }: { title: string; note?: React.ReactNode; children: React.ReactNode; id: string }) {
  return (
    <section aria-labelledby={id} className="space-y-3 rounded-xl border bg-card p-5">
      <div className="space-y-1">
        <h2 id={id} className="text-base font-semibold">
          {title}
        </h2>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </div>
      {children}
    </section>
  );
}
