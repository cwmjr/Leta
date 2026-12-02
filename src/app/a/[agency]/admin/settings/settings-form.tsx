"use client";

import { useActionState, useEffect } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { initialActionState, type ActionState, type Agency } from "@/lib/types";

export function SettingsForm({
  agency,
  action,
}: {
  agency: Pick<Agency, "name" | "jurisdiction" | "primary_color" | "settings" | "slug" | "state">;
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
}) {
  const [state, formAction] = useActionState(action, initialActionState);
  useEffect(() => {
    if (state.ok && state.message) toast.success(state.message);
  }, [state]);

  return (
    <form action={formAction} className="max-w-xl space-y-6">
      <section className="space-y-4">
        <h2 className="font-medium">Agency profile</h2>
        <div className="space-y-2">
          <Label htmlFor="name">Agency name</Label>
          <Input id="name" name="name" defaultValue={agency.name} required />
          <FieldError state={state} name="name" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="jurisdiction">Jurisdiction</Label>
          <Input
            id="jurisdiction"
            name="jurisdiction"
            defaultValue={agency.jurisdiction ?? ""}
            placeholder="City of Springfield"
          />
          <p className="text-xs text-muted-foreground">
            State: {agency.state ?? "not set"} · Address: /a/{agency.slug}. Ask a platform admin to change
            these.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="primaryColor">Brand color</Label>
          <div className="flex items-center gap-2">
            <Input
              id="primaryColor"
              name="primaryColor"
              defaultValue={agency.primary_color ?? ""}
              placeholder="#1e3a5f"
              className="max-w-40 font-mono"
            />
            {agency.primary_color && (
              <span
                className="size-8 rounded-md border"
                style={{ backgroundColor: agency.primary_color }}
                aria-hidden
              />
            )}
          </div>
          <p className="text-xs text-muted-foreground">Pick a dark color so white text stays readable.</p>
          <FieldError state={state} name="primaryColor" />
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="font-medium">Permissions</h2>
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            name="ftoCanPublish"
            defaultChecked={agency.settings.fto_can_publish}
            className="mt-0.5 size-4 accent-primary"
          />
          <span>
            <span className="font-medium">FTOs can publish training content</span>
            <span className="block text-muted-foreground">
              Off: FTOs can draft lessons and scenarios, and an agency admin publishes them.
            </span>
          </span>
        </label>
        <div className="space-y-2">
          <Label htmlFor="tutorScope">AI tutor searches</Label>
          <NativeSelect id="tutorScope" name="tutorScope" defaultValue={agency.settings.tutor_scope}>
            <option value="training_set">Only the statutes and cases selected for training</option>
            <option value="whole_library">The whole law library (others labeled &quot;outside training set&quot;)</option>
          </NativeSelect>
        </div>
      </section>

      {!state.ok && <FormMessage state={state} />}
      <SubmitButton pendingLabel="Saving…">Save settings</SubmitButton>
    </form>
  );
}
