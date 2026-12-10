"use client";

import { useState, useTransition } from "react";
import { Loader2Icon, PlusIcon, SparklesIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ChipPicker } from "@/components/forms/chip-picker";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import { formatUsd } from "@/lib/ai/models";
import { MAX_INTENT_CHARS } from "@/lib/learn/generate";
import { TASK_LABELS, TASK_TYPES, type TaskType } from "@/lib/scenarios/content";
import { MAX_PLANNED_SCENARIOS, PLAN_SCENARIOS_COST } from "@/lib/scenarios/generate";
import { DIFFICULTY_LABELS, type ScenarioDifficulty, type ScenarioPool } from "@/lib/scenarios/types";
import type { ActionState } from "@/lib/types";
import type { PlanRequest, ScenarioPlanState } from "./actions";

type Named = { id: string; name: string };

export function PoolSelect(props: React.ComponentProps<"select">) {
  return (
    <NativeSelect {...props}>
      <option value="test">Test: only when it&apos;s assigned</option>
      <option value="practice">Practice: open to every trainee</option>
    </NativeSelect>
  );
}

export function NewScenarioDialog({ create, categories }: { create: (prev: ActionState, formData: FormData) => Promise<ActionState>; categories: Named[] }) {
  const [state, form] = useActionForm(create);
  return (
    <Dialog>
      <DialogTrigger className={buttonVariants({ variant: "outline", size: "sm" })}>
        <PlusIcon aria-hidden />
        New scenario
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form {...form} className="space-y-4">
          <DialogHeader>
            <DialogTitle>New Scenario</DialogTitle>
            <DialogDescription>It starts as an empty draft. Only staff can see it until it&apos;s published.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="new-title">Name</Label>
            <Input id="new-title" name="title" required maxLength={160} placeholder="Vehicle on Harbor Road" />
            <p className="text-xs text-muted-foreground">Trainees see it before they start, so don&apos;t give the answer away.</p>
            <FieldError state={state} name="title" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="new-category">Category</Label>
              <NativeSelect id="new-category" name="categoryId" defaultValue="">
                <option value="">No category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-pool">Used for</Label>
              <PoolSelect id="new-pool" name="pool" defaultValue="test" />
            </div>
          </div>
          <FormMessage state={state} />
          <DialogFooter>
            <SubmitButton pendingLabel="Creating…">Create scenario</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "Six domestic violence calls that test…": AI plans them as drafts. */
export function PlanScenariosForm({ plan, categories, reportTypes }: { plan: (input: PlanRequest) => Promise<ScenarioPlanState>; categories: Named[]; reportTypes: Named[] }) {
  const [intent, setIntent] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [count, setCount] = useState(3);
  const [pool, setPool] = useState<ScenarioPool>("test");
  const [difficulty, setDifficulty] = useState<ScenarioDifficulty | "">("");
  const [tasks, setTasks] = useState<string[]>(["report", "forms", "legal"]);
  const [reportTypeId, setReportTypeId] = useState(reportTypes[0]?.id ?? "");
  const [state, setState] = useState<ScenarioPlanState>({ ok: false });
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="space-y-4 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setState({ ok: false });
          const result = await plan({ intent, categoryId: categoryId || null, count, pool, difficulty: difficulty || null, tasks: tasks as TaskType[], reportTypeId: reportTypeId || null });
          setState(result);
          if (result.ok) setIntent("");
        });
      }}
    >
      <div className="space-y-1">
        <h2 className="font-medium">Plan Scenarios with AI</h2>
        <p className="text-sm text-muted-foreground">Say what to test. AI plans calls that cover it from your training set, policy, forms and procedures. You read the plans before anything is written.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
        <div className="space-y-2">
          <Label htmlFor="plan-intent">What should they test?</Label>
          <Textarea id="plan-intent" value={intent} onChange={(e) => setIntent(e.target.value)} rows={4} maxLength={MAX_INTENT_CHARS} disabled={pending} placeholder="Deciding whether a vehicle may be stored, doing the inventory, and filling in the storage form. Include one where storing it would be wrong." />
        </div>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="plan-category">Category</Label>
            <NativeSelect id="plan-category" value={categoryId} disabled={pending} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">No category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="plan-count">How many</Label>
            <Input id="plan-count" type="number" min={1} max={MAX_PLANNED_SCENARIOS} value={count} disabled={pending} onChange={(e) => setCount(Math.min(MAX_PLANNED_SCENARIOS, Math.max(1, Number(e.target.value) || 1)))} />
          </div>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="plan-pool">Used for</Label>
          <PoolSelect id="plan-pool" value={pool} disabled={pending} onChange={(e) => setPool(e.target.value as ScenarioPool)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="plan-difficulty">Difficulty</Label>
          <NativeSelect id="plan-difficulty" value={difficulty} disabled={pending} onChange={(e) => setDifficulty(e.target.value as ScenarioDifficulty | "")}>
            <option value="">A mix</option>
            {(Object.keys(DIFFICULTY_LABELS) as ScenarioDifficulty[]).map((d) => (
              <option key={d} value={d}>
                {DIFFICULTY_LABELS[d]}
              </option>
            ))}
          </NativeSelect>
        </div>
        {tasks.includes("report") && (
          <div className="space-y-1.5">
            <Label htmlFor="plan-report">Kind of report</Label>
            <NativeSelect id="plan-report" value={reportTypeId} disabled={pending} onChange={(e) => setReportTypeId(e.target.value)}>
              <option value="">A plain narrative</option>
              {reportTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
      </div>
      <ChipPicker legend="Tasks" options={TASK_TYPES.map((t) => ({ id: t, label: TASK_LABELS[t] }))} value={tasks} onChange={setTasks} />
      {!state.ok && <FormMessage state={state} />}
      {state.ok && (
        <div role="status" className="space-y-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
          <p>Planned {state.created === 1 ? "1 scenario" : `${state.created} scenarios`}. Read the plans below, change what you like, then have AI write them.</p>
          {!!state.gaps?.length && (
            <div>
              <p>Worth checking in your library, where it has gaps or contradicts itself:</p>
              <ul className="list-disc pl-5">
                {state.gaps.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || intent.trim().length < 10 || tasks.length === 0}>
          {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
          {pending ? "Planning…" : count === 1 ? "Plan the scenario" : `Plan ${count} scenarios`}
        </Button>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {pending ? "This usually takes about a minute." : `About ${formatUsd(PLAN_SCENARIOS_COST)}. It only makes drafts.`}
        </p>
      </div>
    </form>
  );
}
