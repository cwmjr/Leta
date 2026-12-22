"use client";

import { useState } from "react";
import { toast } from "sonner";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AgencyPlace } from "@/lib/law/places";
import type { ActionState } from "@/lib/types";
import { JurisdictionSelect } from "./law-source-forms";

/** Where the agency is, which decides the shared law it's offered. */
export function PlaceForm({ place, action }: { place: AgencyPlace; action: (prev: ActionState, formData: FormData) => Promise<ActionState> }) {
  const [usState, setUsState] = useState(place.state ?? "");
  const [state, form] = useActionForm(async (prev, formData) => {
    const result = await action(prev, formData);
    if (result.ok) toast.success(result.message ?? "Saved.");
    return result;
  });
  return (
    <form {...form} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="place-state">State</Label>
          <JurisdictionSelect id="place-state" value={usState} onChange={setUsState} offer="states" />
          <FieldError state={state} name="jurisdiction" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="place-county">County or parish</Label>
          <Input id="place-county" name="county" defaultValue={place.county} maxLength={80} />
          <FieldError state={state} name="county" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="place-city">City or town</Label>
          <Input id="place-city" name="city" defaultValue={place.city} maxLength={80} />
          <p className="text-xs text-muted-foreground">Leave empty if you serve the whole county or parish.</p>
          <FieldError state={state} name="city" />
        </div>
      </div>
      {!state.ok && <FormMessage state={state} />}
      <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
    </form>
  );
}
