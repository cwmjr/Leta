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
import type { ActionState } from "@/lib/types";
import type { ModuleInput } from "../../actions";

type Props = {
  initial: ModuleInput;
  categories: { id: string; name: string }[];
  /** Modules that can be required first. */
  others: { id: string; label: string }[];
  save: (input: ModuleInput) => Promise<ActionState>;
};

export function ModuleDetails({ initial, categories, others, save }: Props) {
  const [m, setM] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [pending, startTransition] = useTransition();
  const set = (patch: Partial<ModuleInput>) => setM((cur) => ({ ...cur, ...patch }));
  const dirty = JSON.stringify(m) !== JSON.stringify(saved);

  return (
    <form
      className="grid gap-4 rounded-xl border bg-card p-4 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const result = await save(m);
          if (result.ok) {
            setSaved(m);
            toast.success(result.message ?? "Saved.");
          } else toast.error(result.message ?? "Couldn't save.");
        });
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="m-title">Name</Label>
        <Input id="m-title" value={m.title} maxLength={160} required onChange={(e) => set({ title: e.target.value })} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="m-category">Category</Label>
        <NativeSelect id="m-category" value={m.categoryId ?? ""} onChange={(e) => set({ categoryId: e.target.value || null })}>
          <option value="">No category</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="space-y-2 md:col-span-2">
        <Label htmlFor="m-description">What trainees will be able to do</Label>
        <Textarea id="m-description" rows={2} maxLength={2000} value={m.description} onChange={(e) => set({ description: e.target.value })} />
      </div>
      {others.length > 0 && (
        <div className="md:col-span-2">
          <ChipPicker legend="Trainees finish these modules first (optional)" options={others} value={m.requires} onChange={(requires) => set({ requires })} />
        </div>
      )}
      <div className="md:col-span-2">
        <Button type="submit" size="sm" disabled={pending || !dirty}>
          {pending && <Loader2Icon className="animate-spin" aria-hidden />}
          {dirty ? "Save details" : "Saved"}
        </Button>
      </div>
    </form>
  );
}
