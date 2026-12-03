"use client";

import { PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";

/** A heading for the part trainees don't see while they work. */
export function AnswerSection({ children, label = "Shown only after the trainee hands it in" }: { children: React.ReactNode; label?: string }) {
  return (
    <section aria-label="Answers" className="space-y-4 rounded-lg border border-dashed bg-muted/30 p-4">
      <p className="text-xs font-medium text-muted-foreground uppercase">{label}</p>
      {children}
    </section>
  );
}

export function AddButton({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={onClick} disabled={disabled}>
      <PlusIcon aria-hidden />
      {children}
    </Button>
  );
}

export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="icon-sm" aria-label={label} onClick={onClick}>
      <Trash2Icon aria-hidden />
    </Button>
  );
}

/** The list with one item changed. */
export const replace = <T,>(items: T[], item: T, change: Partial<T>) => items.map((x) => (x === item ? { ...x, ...change } : x));
