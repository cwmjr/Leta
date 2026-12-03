"use client";

import { useState, useTransition } from "react";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/lib/types";

/** Keeps a list in the order people put it in, saving each move. Goes back if a save fails. */
export function useOrder<T extends { id: string }>(items: T[], save: (ids: string[]) => Promise<ActionState>) {
  const [moved, setMoved] = useState<string[] | null>(null);
  const [pending, startTransition] = useTransition();
  const at = new Map((moved ?? []).map((id, i) => [id, i]));
  const ordered = moved ? [...items].sort((a, b) => (at.get(a.id) ?? items.length) - (at.get(b.id) ?? items.length)) : items;
  const move = (from: number, to: number) => {
    const ids = ordered.map((i) => i.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    setMoved(ids);
    startTransition(async () => {
      const result = await save(ids);
      if (!result.ok) {
        setMoved(null);
        toast.error(result.message ?? "Couldn't save the order.");
      }
    });
  };
  return { ordered, move, pending };
}

export function OrderButtons({ index, count, label, move, disabled }: { index: number; count: number; label: string; move: (from: number, to: number) => void; disabled?: boolean }) {
  return (
    <span className="flex">
      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${label} up`} disabled={disabled || index === 0} onClick={() => move(index, index - 1)}>
        <ArrowUpIcon aria-hidden />
      </Button>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${label} down`} disabled={disabled || index === count - 1} onClick={() => move(index, index + 1)}>
        <ArrowDownIcon aria-hidden />
      </Button>
    </span>
  );
}
