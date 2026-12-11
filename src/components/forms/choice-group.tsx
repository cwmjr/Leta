"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";

export type Choice = { value: string; label: string; hint?: string; disabled?: boolean };

type Props = {
  legend: string;
  choices: Choice[];
  /** For a form: the field's name. Left out, the group gets one of its own. */
  name?: string;
  /** Controlled, with onChange; or uncontrolled with defaultValue. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Says the legend to screen readers only, when a heading nearby already does. */
  hideLegend?: boolean;
  /** The grid's columns, as classes; by default as many as fit. */
  className?: string;
  disabled?: boolean;
};

/**
 * A few choices, all in view, to click instead of opening a dropdown. Radio buttons underneath, so arrow keys move
 * between them and forms send the value. For long lists, a select still fits better.
 */
export function ChoiceGroup({ legend, choices, name, value, defaultValue, onChange, hideLegend, className, disabled }: Props) {
  const own = useId();
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className={cn("text-sm font-medium", hideLegend && "sr-only")}>{legend}</legend>
      <div className={cn("grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(10rem,1fr))]", className)}>
        {choices.map((c) => (
          <label
            key={c.value}
            className={cn(
              "flex cursor-pointer items-start gap-2.5 rounded-lg border bg-card px-3 py-2.5 text-sm transition-colors hover:bg-accent/40",
              "has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:checked]:ring-1 has-[:checked]:ring-primary",
              "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50",
            )}
          >
            <input
              type="radio"
              name={name ?? own}
              value={c.value}
              {...(value !== undefined ? { checked: value === c.value } : { defaultChecked: defaultValue === c.value })}
              onChange={() => onChange?.(c.value)}
              disabled={c.disabled}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span className="min-w-0">
              <span className="block font-medium">{c.label}</span>
              {c.hint && <span className="block text-xs text-muted-foreground">{c.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
