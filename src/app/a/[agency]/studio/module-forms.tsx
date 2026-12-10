"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Loader2Icon, PlusIcon, SparklesIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import { formatUsd } from "@/lib/ai/models";
import { MAX_INTENT_CHARS, PLAN_COST } from "@/lib/learn/generate";
import type { ActionState } from "@/lib/types";
import type { PlanState } from "./actions";

type Category = { id: string; name: string };

function CategorySelect({ categories, empty, ...props }: { categories: Category[]; empty: string } & React.ComponentProps<"select">) {
  return (
    <NativeSelect {...props}>
      <option value="">{empty}</option>
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </NativeSelect>
  );
}

export function NewModuleDialog({ create, categories }: { create: (prev: ActionState, formData: FormData) => Promise<ActionState>; categories: Category[] }) {
  const [state, form] = useActionForm(create);
  return (
    <Dialog>
      <DialogTrigger className={buttonVariants({ variant: "outline", size: "sm" })}>
        <PlusIcon aria-hidden />
        New module
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form {...form} className="space-y-4">
          <DialogHeader>
            <DialogTitle>New Module</DialogTitle>
            <DialogDescription>A module is a short course on one subject. Trainees see it once it&apos;s published.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="module-title">Name</Label>
            <Input id="module-title" name="title" required maxLength={160} placeholder="Vehicle impounds" />
            <FieldError state={state} name="title" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="module-category">Category</Label>
            <CategorySelect id="module-category" name="categoryId" categories={categories} empty="No category" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="module-description">What trainees will be able to do (optional)</Label>
            <Textarea id="module-description" name="description" rows={3} maxLength={2000} />
            <FieldError state={state} name="description" />
          </div>
          <FormMessage state={state} />
          <DialogFooter>
            <SubmitButton pendingLabel="Creating…">Create module</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "Build a module about…": AI plans it as a draft, with a plan for each lesson. */
export function PlanModuleForm({ slug, plan, categories }: { slug: string; plan: (input: { intent: string; categoryId: string | null }) => Promise<PlanState>; categories: Category[] }) {
  const [intent, setIntent] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [state, setState] = useState<PlanState>({ ok: false });
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="space-y-3 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setState({ ok: false });
          const result = await plan({ intent, categoryId: categoryId || null });
          setState(result);
          if (result.ok) setIntent("");
        });
      }}
    >
      <div className="space-y-1">
        <h2 className="font-medium">Plan a Module with AI</h2>
        <p className="text-sm text-muted-foreground">
          Say what trainees should be able to do. AI plans the lessons from your training set, policy, forms and procedures, and you decide what happens next.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
        <div className="space-y-2">
          <Label htmlFor="plan-intent">What should it teach?</Label>
          <Textarea
            id="plan-intent"
            value={intent}
            onChange={(e) => setIntent(e.target.value)}
            rows={3}
            maxLength={MAX_INTENT_CHARS}
            disabled={pending}
            placeholder="When and how to impound a vehicle: the authority for it, the inventory, the storage form, and writing it up."
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="plan-category">Category</Label>
          <CategorySelect id="plan-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} disabled={pending} categories={categories} empty="Let AI choose" />
        </div>
      </div>
      {!state.ok && <FormMessage state={state} />}
      {state.ok && state.moduleId && (
        <div role="status" className="space-y-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
          <p>
            Planned a module with {state.lessons} {state.lessons === 1 ? "lesson" : "lessons"}.{" "}
            <Link href={`/a/${slug}/studio/modules/${state.moduleId}`} className="font-medium underline">
              Review the plan
            </Link>
          </p>
          {state.gaps && state.gaps.length > 0 && (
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
        <Button type="submit" disabled={pending || intent.trim().length < 10}>
          {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
          {pending ? "Planning…" : "Plan the module"}
        </Button>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {pending ? "This usually takes about a minute." : `About ${formatUsd(PLAN_COST)}. It only makes a draft.`}
        </p>
      </div>
    </form>
  );
}
