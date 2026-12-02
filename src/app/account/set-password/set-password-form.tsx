"use client";

import { useActionState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { initialActionState } from "@/lib/types";
import { setPassword } from "./actions";

export function SetPasswordForm({ fullName }: { fullName: string }) {
  const [state, action] = useActionState(setPassword, initialActionState);
  return (
    <form action={action} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="fullName">Full name</Label>
        <Input id="fullName" name="fullName" defaultValue={fullName} autoComplete="name" required />
        <FieldError state={state} name="fullName" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">New password</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" required />
        <p className="text-xs text-muted-foreground">At least 10 characters, with a letter and a number.</p>
        <FieldError state={state} name="password" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirm">Confirm password</Label>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
        <FieldError state={state} name="confirm" />
      </div>
      <FormMessage state={state} />
      <SubmitButton className="w-full" pendingLabel="Saving…">
        Save and continue
      </SubmitButton>
    </form>
  );
}
