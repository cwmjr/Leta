"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";

export type CheckTile<T extends string = string> = {
  value: T;
  label: string;
  hint?: string;
  /** Why it can't be ticked, with somewhere to fix that. */
  missing?: { text: string; href?: string; action?: string };
};

type Props<T extends string> = { legend: string; tiles: CheckTile<T>[]; value: T[]; onChange: (value: T[]) => void; disabled?: boolean; className?: string };

/** Things to tick, all in view, as many as apply. The checkbox counterpart of ChoiceGroup. */
export function CheckTiles<T extends string>({ legend, tiles, value, onChange, disabled, className }: Props<T>) {
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-sm font-medium">{legend}</legend>
      <div className={cn("grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(11rem,1fr))]", className)}>
        {tiles.map((t) =>
          t.missing ? (
            <div key={t.value} className="rounded-lg border border-dashed px-3 py-2.5 text-sm">
              <span className="block font-medium text-muted-foreground">{t.label}</span>
              <span className="block text-xs text-muted-foreground">
                {t.missing.text}
                {t.missing.href && (
                  <>
                    {" "}
                    <Link href={t.missing.href} className="font-medium text-foreground underline">
                      {t.missing.action}
                    </Link>
                  </>
                )}
              </span>
            </div>
          ) : (
            <label
              key={t.value}
              className={cn(
                "flex cursor-pointer items-start gap-2.5 rounded-lg border bg-card px-3 py-2.5 text-sm transition-colors hover:bg-accent/40",
                "has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:checked]:ring-1 has-[:checked]:ring-primary",
                "has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50",
              )}
            >
              <input
                type="checkbox"
                checked={value.includes(t.value)}
                onChange={(e) => onChange(e.target.checked ? [...value, t.value] : value.filter((v) => v !== t.value))}
                className="mt-0.5 size-4 shrink-0 accent-primary"
              />
              <span className="min-w-0">
                <span className="block font-medium">{t.label}</span>
                {t.hint && <span className="block text-xs text-muted-foreground">{t.hint}</span>}
              </span>
            </label>
          ),
        )}
      </div>
    </fieldset>
  );
}
