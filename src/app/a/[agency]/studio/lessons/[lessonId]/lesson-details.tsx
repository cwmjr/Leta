"use client";

import { useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ChipPicker } from "@/components/forms/chip-picker";
import type { ActionState } from "@/lib/types";
import type { LessonDetails } from "../../actions";

type Props = { initial: LessonDetails; objectives: { id: string; label: string }[]; save: (input: LessonDetails) => Promise<ActionState>; startOpen: boolean };

/** A lesson's name, summary, plan and objectives. */
export function LessonDetailsForm({ initial, objectives, save, startOpen }: Props) {
  const [d, setD] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [pending, startTransition] = useTransition();
  const set = (patch: Partial<LessonDetails>) => setD((cur) => ({ ...cur, ...patch }));
  const dirty = JSON.stringify(d) !== JSON.stringify(saved);

  return (
    <details open={startOpen} className="rounded-xl border bg-card">
      <summary className="cursor-pointer px-4 py-3 font-medium">Details and Plan{dirty && <span className="text-sm font-normal text-muted-foreground"> (not saved)</span>}</summary>
      <form
        className="space-y-4 border-t p-4"
        onSubmit={(e) => {
          e.preventDefault();
          startTransition(async () => {
            const result = await save(d);
            if (result.ok) {
              setSaved(d);
              toast.success(result.message ?? "Saved.");
            } else toast.error(result.message ?? "Couldn't save.");
          });
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="l-title">Name</Label>
          <Input id="l-title" value={d.title} maxLength={160} required onChange={(e) => set({ title: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="l-summary">Summary for trainees</Label>
          <Textarea id="l-summary" rows={1} maxLength={1000} value={d.summary} onChange={(e) => set({ summary: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="l-brief">Plan</Label>
          <Textarea id="l-brief" rows={4} maxLength={6000} value={d.brief} onChange={(e) => set({ brief: e.target.value })} className="max-h-[50dvh]" />
          <p className="text-xs text-muted-foreground">
            What to teach, in what order, and which statutes, policy, forms and procedures to use. The lesson is written from this, and trainees never see it. Name forms and procedures as they&apos;re named in your library.
          </p>
        </div>
        {objectives.length > 0 && <ChipPicker legend="Objectives it teaches" options={objectives} value={d.objectiveIds} onChange={(objectiveIds) => set({ objectiveIds })} />}
        <Button type="submit" size="sm" disabled={pending || !dirty}>
          {pending && <Loader2Icon className="animate-spin" aria-hidden />}
          {dirty ? "Save details" : "Saved"}
        </Button>
      </form>
    </details>
  );
}
