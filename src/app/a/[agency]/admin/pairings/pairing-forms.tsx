"use client";

import { useActionState, useEffect, useTransition } from "react";
import { XIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { initialActionState, type ActionState } from "@/lib/types";

type Option = { id: string; label: string };

export function AddPairingForm({
  action,
  supervisors,
  trainees,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  supervisors: Option[];
  trainees: Option[];
}) {
  const [state, formAction] = useActionState(action, initialActionState);
  useEffect(() => {
    if (state.ok && state.message) toast.success(state.message);
  }, [state]);

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
      <div className="min-w-48 flex-1 space-y-2">
        <Label htmlFor="pair-fto">FTO</Label>
        <NativeSelect id="pair-fto" name="ftoUserId" required defaultValue="">
          <option value="" disabled>
            Choose an FTO
          </option>
          {supervisors.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="min-w-48 flex-1 space-y-2">
        <Label htmlFor="pair-trainee">Trainee</Label>
        <NativeSelect id="pair-trainee" name="traineeUserId" required defaultValue="">
          <option value="" disabled>
            Choose a trainee
          </option>
          {trainees.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <SubmitButton pendingLabel="Pairing…">Pair</SubmitButton>
      {!state.ok && <FormMessage state={state} className="w-full" />}
    </form>
  );
}

export function RemovePairingButton({
  label,
  action,
}: {
  label: string;
  action: () => Promise<ActionState>;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await action();
          if (result.ok) toast.success(result.message ?? "Removed.");
          else toast.error(result.message ?? "Couldn't remove it.");
        })
      }
    >
      <XIcon aria-hidden />
    </Button>
  );
}
