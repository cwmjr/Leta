"use client";

import { useConfirm } from "@/components/ui/confirm";
import { useActionState, useState, useTransition } from "react";
import { Loader2Icon, PlusIcon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { CriteriaEditor, SectionsEditor } from "@/components/studio/report-shape";
import { aboutCost } from "@/lib/ai/models";
import { REPORT_TYPE_COST } from "@/lib/scenarios/generate";
import { REPORT_TEMPLATES } from "@/lib/scenarios/report-templates";
import { initialActionState, type ActionState } from "@/lib/types";
import type { ReportTypeDraft, ReportTypeInput } from "./actions";

export function NewReportTypeForm({ create }: { create: (prev: ActionState, formData: FormData) => Promise<ActionState> }) {
  const [state, action] = useActionState(create, initialActionState);
  return (
    <form action={action} className="max-w-3xl space-y-3 rounded-xl border bg-card p-4">
      <h2 className="font-medium">Add a report type</h2>
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <div className="space-y-1.5">
          <Label htmlFor="type-template">Start from</Label>
          <NativeSelect id="type-template" name="template" defaultValue="plain">
            {REPORT_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="type-name">Name (optional)</Label>
          <Input id="type-name" name="name" maxLength={120} placeholder="What your agency calls it" />
        </div>
        <SubmitButton variant="outline">
          <PlusIcon aria-hidden />
          Add
        </SubmitButton>
      </div>
      <p className="text-xs text-muted-foreground">These are common sections and criteria, not your agency&apos;s rules. Check them against your own manual, or let AI fill them in from it on the next page.</p>
      <FieldError state={state} name="name" />
      <FormMessage state={state} />
    </form>
  );
}

type Props = {
  initial: ReportTypeInput;
  save: (input: ReportTypeInput) => Promise<ActionState>;
  /** Missing when AI isn't connected. */
  draft?: (input: { name: string; description: string }) => Promise<ReportTypeDraft>;
};

export function ReportTypeEditor({ initial, save, draft }: Props) {
  const confirmIt = useConfirm();
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [gaps, setGaps] = useState<string[]>([]);
  const [error, setError] = useState<ActionState>({ ok: false });
  const [doing, setDoing] = useState<"save" | "draft" | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = JSON.stringify(value) !== JSON.stringify(saved);
  const set = (change: Partial<ReportTypeInput>) => setValue((now) => ({ ...now, ...change }));

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        setDoing("save");
        startTransition(async () => {
          const result = await save(value);
          setError(result.ok ? { ok: false } : result);
          if (result.ok) {
            setSaved(value);
            toast.success(result.message);
          }
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
        <div className="space-y-1.5">
          <Label htmlFor="rt-name">Name</Label>
          <Input id="rt-name" value={value.name} maxLength={120} required onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rt-description">When officers write it</Label>
          <Textarea id="rt-description" rows={1} maxLength={2000} value={value.description} onChange={(e) => set({ description: e.target.value })} />
        </div>
      </div>
      {draft && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
          <Button
            type="button"
            variant="outline"
            disabled={pending || !value.name.trim()}
            onClick={async () => {
              if (!(await confirmIt({ title: "Replace the sections and criteria below with ones from your documents?", body: "Nothing is saved until you save it.", confirm: "Fill it in" }))) return;
              setDoing("draft");
              startTransition(async () => {
                const result = await draft({ name: value.name, description: value.description });
                if (!result.ok || !result.sections || !result.criteria) return setError(result);
                setError({ ok: false });
                set({ description: value.description || result.description || "", sections: result.sections, criteria: result.criteria });
                setGaps(result.gaps ?? []);
                toast.success("Drafted from your documents. Check it, then save.");
              });
            }}
          >
            {pending && doing === "draft" ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
            {pending && doing === "draft" ? "Reading your documents…" : "Fill it in from your documents"}
          </Button>
          <p className="min-w-60 flex-1 text-xs text-muted-foreground">AI works out the sections and criteria from your report manual and policy{aboutCost(REPORT_TYPE_COST)}.</p>
        </div>
      )}
      {gaps.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-800 dark:bg-amber-950">
          <p className="font-medium">Your documents don&apos;t settle everything:</p>
          <ul className="list-disc space-y-1 pl-5">
            {gaps.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionsEditor sections={value.sections} onChange={(sections) => set({ sections })} />
        <CriteriaEditor criteria={value.criteria} onChange={(criteria) => set({ criteria })} />
      </div>
      <FormMessage state={error} />
      <Button type="submit" disabled={pending || !dirty}>
        {pending && doing === "save" && <Loader2Icon className="animate-spin" aria-hidden />}
        {dirty ? "Save report type" : "Saved"}
      </Button>
    </form>
  );
}
