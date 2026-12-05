"use client";

import { useActionState, useEffect } from "react";
import { toast } from "sonner";
import { FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { initialActionState } from "@/lib/types";
import { saveNoticeSettings } from "./actions";

export type NoticeChoice = { name: "new_work" | "reviews" | "summary"; label: string; hint: string; on: boolean };

export function NoticesForm({ choices }: { choices: NoticeChoice[] }) {
  const [state, action] = useActionState(saveNoticeSettings, initialActionState);
  useEffect(() => {
    if (state.ok && state.message) toast.success(state.message);
  }, [state]);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="shown" value={choices.map((c) => c.name).join(",")} />
      <fieldset className="space-y-3">
        <legend className="sr-only">Emails to get</legend>
        {choices.map((c) => (
          <label key={c.name} className="flex items-start gap-3 text-sm">
            <input type="checkbox" name={c.name} defaultChecked={c.on} className="mt-0.5 size-4 accent-primary" />
            <span>
              <span className="font-medium">{c.label}</span>
              <span className="block text-muted-foreground">{c.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {!state.ok && <FormMessage state={state} />}
      <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
    </form>
  );
}
