"use client";

import { useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ChipPicker } from "@/components/forms/chip-picker";
import { TASK_LABELS, TASK_TYPES, type TaskType } from "@/lib/scenarios/content";
import { DIFFICULTY_LABELS, type ScenarioDifficulty, type ScenarioPool } from "@/lib/scenarios/types";
import type { ActionState } from "@/lib/types";
import type { ScenarioDetails } from "../actions";
import { PoolSelect } from "../scenario-forms";

type Option = { id: string; label: string };
type Props = {
  initial: ScenarioDetails;
  categories: Option[];
  events: Option[];
  objectives: Option[];
  reportTypes: Option[];
  save: (input: ScenarioDetails) => Promise<ActionState>;
  startOpen: boolean;
};

/** A scenario's name, use, events and the plan AI writes from. */
export function ScenarioDetailsForm({ initial, categories, events, objectives, reportTypes, save, startOpen }: Props) {
  const [d, setD] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [pending, startTransition] = useTransition();
  const set = (patch: Partial<ScenarioDetails>) => setD((now) => ({ ...now, ...patch }));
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
          <Label htmlFor="s-title">Name</Label>
          <Input id="s-title" value={d.title} maxLength={160} required onChange={(e) => set({ title: e.target.value })} />
          <p className="text-xs text-muted-foreground">Trainees see it before they start, so don&apos;t give the answer away.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="s-category">Category</Label>
            <NativeSelect id="s-category" value={d.categoryId ?? ""} onChange={(e) => set({ categoryId: e.target.value || null })}>
              <option value="">No category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="s-pool">Used for</Label>
            <PoolSelect id="s-pool" value={d.pool} onChange={(e) => set({ pool: e.target.value as ScenarioPool })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="s-difficulty">Difficulty</Label>
            <NativeSelect id="s-difficulty" value={d.difficulty} onChange={(e) => set({ difficulty: e.target.value as ScenarioDifficulty })}>
              {(Object.keys(DIFFICULTY_LABELS) as ScenarioDifficulty[]).map((x) => (
                <option key={x} value={x}>
                  {DIFFICULTY_LABELS[x]}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
        {events.length > 0 && (
          <div className="space-y-1">
            <ChipPicker legend="Events in it" options={events} value={d.eventIds} onChange={(eventIds) => set({ eventIds })} />
            <p className="text-xs text-muted-foreground">Your policy rules use these, with the category, to work out which forms and procedures it needs.</p>
          </div>
        )}
        {objectives.length > 0 && <ChipPicker legend="Objectives it tests" options={objectives} value={d.objectiveIds} onChange={(objectiveIds) => set({ objectiveIds })} />}
        <div className="space-y-1.5">
          <Label htmlFor="s-brief">Plan</Label>
          <Textarea id="s-brief" rows={5} maxLength={6000} value={d.brief} onChange={(e) => set({ brief: e.target.value })} className="max-h-[50dvh]" />
          <p className="text-xs text-muted-foreground">What happens, what makes it hard, and what it turns on. AI writes from this, and trainees never see it.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-[1fr_16rem]">
          <ChipPicker legend="Tasks for AI to write" options={TASK_TYPES.map((t) => ({ id: t, label: TASK_LABELS[t] }))} value={d.tasks} onChange={(tasks) => set({ tasks: tasks as TaskType[] })} />
          {d.tasks.includes("report") && (
            <div className="space-y-1.5">
              <Label htmlFor="s-report">Kind of report</Label>
              <NativeSelect id="s-report" value={d.reportTypeId ?? ""} onChange={(e) => set({ reportTypeId: e.target.value || null })}>
                <option value="">A plain narrative</option>
                {reportTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
        </div>
        <Button type="submit" size="sm" disabled={pending || !dirty}>
          {pending && <Loader2Icon className="animate-spin" aria-hidden />}
          {dirty ? "Save details" : "Saved"}
        </Button>
      </form>
    </details>
  );
}
