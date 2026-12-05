"use client";

import { useConfirm } from "@/components/ui/confirm";
import { useActionState, useEffect, useRef, useTransition } from "react";
import { Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { initialActionState, type ActionState } from "@/lib/types";

export function CreateCohortForm({
  action,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
}) {
  const [state, formAction] = useActionState(action, initialActionState);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok && state.message) {
      toast.success(state.message);
      ref.current?.reset();
    }
  }, [state]);

  return (
    <form ref={ref} action={formAction} className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
      <div className="min-w-56 flex-1 space-y-2">
        <Label htmlFor="cohort-name">Cohort name</Label>
        <Input id="cohort-name" name="name" placeholder="Academy Class 2027-1" required />
        <FieldError state={state} name="name" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="cohort-start">Starts</Label>
        <Input id="cohort-start" name="startsOn" type="date" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="cohort-end">Ends</Label>
        <Input id="cohort-end" name="endsOn" type="date" />
        <FieldError state={state} name="endsOn" />
      </div>
      <SubmitButton pendingLabel="Creating…">Create cohort</SubmitButton>
      {!state.ok && <FormMessage state={state} className="w-full" />}
    </form>
  );
}

export function DeleteCohortButton({ name, action }: { name: string; action: () => Promise<ActionState> }) {
  const confirmIt = useConfirm();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`Delete ${name}`}
      disabled={pending}
      onClick={async () => {
        if (!(await confirmIt({ title: `Delete the cohort "${name}"?`, body: "Its trainees stay in the agency.", confirm: "Delete cohort", destructive: true }))) return;
        startTransition(async () => {
          const result = await action();
          if (result.ok) toast.success(result.message ?? "Deleted.");
          else toast.error(result.message ?? "Couldn't delete it.");
        });
      }}
    >
      <Trash2Icon aria-hidden />
    </Button>
  );
}
