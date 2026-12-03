"use client";

import { useActionState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { initialActionState, type ActionState, type Agency } from "@/lib/types";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

export function AgencyEditForm({ agency, action }: { agency: Agency; action: Action }) {
  const [state, formAction] = useActionState(action, initialActionState);
  useEffect(() => {
    if (state.ok && state.message) toast.success(state.message);
  }, [state]);

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="agencyId" value={agency.id} />
      <div className="space-y-2">
        <Label htmlFor="edit-name">Name</Label>
        <Input id="edit-name" name="name" defaultValue={agency.name} required />
        <FieldError state={state} name="name" />
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_6rem]">
        <div className="space-y-2">
          <Label htmlFor="edit-slug">Web address</Label>
          <Input id="edit-slug" name="slug" defaultValue={agency.slug} className="font-mono" required />
          <FieldError state={state} name="slug" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="edit-state">State</Label>
          <Input id="edit-state" name="state" defaultValue={agency.state ?? ""} maxLength={2} className="uppercase" />
          <FieldError state={state} name="state" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="edit-status">Status</Label>
          <NativeSelect id="edit-status" name="status" defaultValue={agency.status}>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </NativeSelect>
        </div>
        <div className="space-y-2">
          <Label htmlFor="edit-budget">AI budget per month (USD)</Label>
          <Input
            id="edit-budget"
            name="budget"
            type="number"
            min={0}
            step="1"
            defaultValue={agency.ai_monthly_budget_usd}
          />
          <FieldError state={state} name="budget" />
        </div>
      </div>
      {!state.ok && <FormMessage state={state} />}
      <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
    </form>
  );
}

export function InviteAdminForm({ agencyId, action }: { agencyId: string; action: Action }) {
  const [state, formAction] = useActionState(action, initialActionState);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok && state.message) {
      toast.success(state.message);
      ref.current?.reset();
    }
  }, [state]);

  return (
    <form ref={ref} action={formAction} className="space-y-3">
      <input type="hidden" name="agencyId" value={agencyId} />
      <p className="text-sm font-medium">Invite another admin</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="admin-full-name">Full name</Label>
          <Input id="admin-full-name" name="fullName" required />
          <FieldError state={state} name="fullName" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="admin-email-invite">Email</Label>
          <Input id="admin-email-invite" name="email" type="email" required />
          <FieldError state={state} name="email" />
        </div>
      </div>
      {!state.ok && <FormMessage state={state} />}
      <SubmitButton variant="outline" pendingLabel="Sending…">
        Send invitation
      </SubmitButton>
    </form>
  );
}
