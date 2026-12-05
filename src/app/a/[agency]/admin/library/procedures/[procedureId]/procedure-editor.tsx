"use client";

import { useConfirm } from "@/components/ui/confirm";
import { useDeferredValue, useEffect, useState, useTransition } from "react";
import { ArrowDownIcon, ArrowUpIcon, Loader2Icon, PlusIcon, SaveIcon, Trash2Icon, WorkflowIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { MermaidDiagram } from "@/components/diagrams/mermaid-diagram";
import { flowchartFromSteps } from "@/lib/procedures/flowchart";
import type { ProcedureStep } from "@/lib/library/types";
import type { ActionState } from "@/lib/types";
import type { ProcedureInput } from "../actions";

const newStep = (): ProcedureStep => ({ id: crypto.randomUUID().slice(0, 8), text: "", required: true, note: "" });

export function ProcedureEditor({
  initial,
  categories,
  documents,
  save,
}: {
  initial: ProcedureInput;
  categories: { id: string; name: string }[];
  documents: { id: string; title: string }[];
  save: (input: ProcedureInput) => Promise<ActionState>;
}) {
  const confirmIt = useConfirm();
  const [p, setP] = useState<ProcedureInput>(initial);
  const [dirty, setDirty] = useState(false);
  const [pending, startTransition] = useTransition();
  const flowchart = useDeferredValue(p.flowchart);
  const set = <K extends keyof ProcedureInput>(k: K, v: ProcedureInput[K]) => {
    setP((cur) => ({ ...cur, [k]: v }));
    setDirty(true);
  };
  const setStep = (i: number, patch: Partial<ProcedureStep>) =>
    set("steps", p.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const moveStep = (i: number, d: -1 | 1) => {
    const steps = [...p.steps];
    [steps[i], steps[i + d]] = [steps[i + d], steps[i]];
    set("steps", steps);
  };

  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const onSave = () =>
    startTransition(async () => {
      const steps = p.steps.filter((s) => s.text.trim());
      const result = await save({ ...p, steps });
      if (result.ok) {
        setP((cur) => ({ ...cur, steps }));
        setDirty(false);
        toast.success(result.message ?? "Saved.");
      } else toast.error(result.message ?? "Couldn't save.");
    });

  return (
    <div className="space-y-6">
      <section className="grid gap-4 rounded-xl border bg-card p-4 md:grid-cols-2">
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="p-title">Title</Label>
          <Input id="p-title" value={p.title} onChange={(e) => set("title", e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="p-category">Category</Label>
          <NativeSelect id="p-category" value={p.categoryId ?? ""} onChange={(e) => set("categoryId", e.target.value || null)}>
            <option value="">No category</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-2">
          <Label htmlFor="p-doc">Policy it comes from</Label>
          <NativeSelect id="p-doc" value={p.sourceDocumentId ?? ""} onChange={(e) => set("sourceDocumentId", e.target.value || null)}>
            <option value="">Not linked</option>
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="p-desc">When it applies</Label>
          <Textarea id="p-desc" rows={2} value={p.description} onChange={(e) => set("description", e.target.value)} />
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Steps</h2>
          <Button variant="outline" size="sm" onClick={() => set("steps", [...p.steps, newStep()])} disabled={p.steps.length >= 200}>
            <PlusIcon aria-hidden />
            Add step
          </Button>
        </div>
        {p.steps.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            No steps yet. Add them in the order an officer should do them.
          </p>
        ) : (
          <ol className="space-y-2">
            {p.steps.map((s, i) => (
              <li key={s.id} className="flex gap-2 rounded-lg border bg-card p-2">
                <span className="w-6 pt-1.5 text-right text-sm font-medium tabular-nums text-muted-foreground">{i + 1}.</span>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Input aria-label={`Step ${i + 1}`} value={s.text} placeholder="What the officer does" onChange={(e) => setStep(i, { text: e.target.value })} />
                  <div className="flex flex-wrap items-center gap-3">
                    <Input
                      aria-label={`Step ${i + 1} note`}
                      className="h-7 min-w-48 flex-1 text-xs"
                      value={s.note}
                      placeholder="Note or policy reference (optional)"
                      onChange={(e) => setStep(i, { note: e.target.value })}
                    />
                    <label className="flex items-center gap-1.5 text-xs">
                      <input type="checkbox" className="size-3.5 accent-primary" checked={s.required} onChange={(e) => setStep(i, { required: e.target.checked })} />
                      Required
                    </label>
                  </div>
                </div>
                <div className="flex flex-col">
                  <Button variant="ghost" size="icon-xs" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => moveStep(i, -1)}>
                    <ArrowUpIcon />
                  </Button>
                  <Button variant="ghost" size="icon-xs" aria-label={`Move step ${i + 1} down`} disabled={i === p.steps.length - 1} onClick={() => moveStep(i, 1)}>
                    <ArrowDownIcon />
                  </Button>
                  <Button variant="ghost" size="icon-xs" aria-label={`Remove step ${i + 1}`} onClick={() => set("steps", p.steps.filter((_, j) => j !== i))}>
                    <Trash2Icon />
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Flowchart</h2>
          <Button
            variant="outline"
            size="sm"
            disabled={!p.steps.some((s) => s.text.trim())}
            onClick={async () => {
              if (p.flowchart.trim() && !(await confirmIt({ title: "Replace the current flowchart with one built from the steps?", confirm: "Replace the flowchart" }))) return;
              set("flowchart", flowchartFromSteps(p.steps));
            }}
          >
            <WorkflowIcon aria-hidden />
            Build from steps
          </Button>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="p-flow">Mermaid source</Label>
            <Textarea
              id="p-flow"
              rows={12}
              className="font-mono text-xs"
              value={p.flowchart}
              placeholder={"flowchart TD\n  a[Arrive] --> b{Injuries?}\n  b -- yes --> c[Request EMS]"}
              onChange={(e) => set("flowchart", e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Optional. Add decision points (for example &ldquo;Injuries?&rdquo;) that a plain list can&apos;t show.
            </p>
          </div>
          <div className="min-h-40 rounded-lg border bg-white p-3">
            {flowchart.trim() ? (
              <MermaidDiagram code={flowchart} label={`Flowchart: ${p.title}`} />
            ) : (
              <p className="text-sm text-muted-foreground">The preview appears here.</p>
            )}
          </div>
        </div>
      </section>

      <div className="sticky bottom-4 flex justify-end">
        <Button onClick={onSave} disabled={pending || !dirty} className="shadow-lg">
          {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <SaveIcon aria-hidden />}
          {dirty ? "Save procedure" : "Saved"}
        </Button>
      </div>
    </div>
  );
}
