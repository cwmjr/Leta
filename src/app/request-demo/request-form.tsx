"use client";

import { startTransition, useActionState } from "react";
import { CheckCircle2Icon, Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { OFFICER_RANGES } from "@/lib/demo-request-types";
import { initialActionState, type ActionState } from "@/lib/types";

type Props = {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  source: "home" | "share" | "direct";
  /** The public link they came from, if any. */
  link: string | null;
};

export function RequestDemoForm({ action, source, link }: Props) {
  const [state, formAction, pending] = useActionState(action, initialActionState);

  if (state.ok) {
    return (
      <div role="status" className="space-y-2 rounded-xl border bg-card p-6">
        <CheckCircle2Icon className="size-6 text-emerald-600" aria-hidden />
        <h2 className="text-lg font-semibold">Thanks. We&apos;ll Be in Touch</h2>
        <p className="text-sm text-muted-foreground">We&apos;ll email you to find a time that suits you. You don&apos;t need to do anything else.</p>
      </div>
    );
  }

  return (
    <form
      action={formAction}
      // Sent by hand, so what they typed stays in the boxes when something needs fixing: a form action on its own
      // empties the form once it's sent.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="space-y-4 rounded-xl border bg-card p-6"
      noValidate
    >
      <input type="hidden" name="source" value={source} />
      {link && <input type="hidden" name="link" value={link} />}
      {/* Left empty by people, who never see it. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="demo-name">Your name</Label>
          <Input id="demo-name" name="name" autoComplete="name" required />
          <FieldError state={state} name="name" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="demo-title">Title or rank (optional)</Label>
          <Input id="demo-title" name="title" autoComplete="organization-title" placeholder="Training Sergeant" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="demo-email">Work email</Label>
          <Input id="demo-email" name="email" type="email" autoComplete="email" required />
          <FieldError state={state} name="email" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="demo-phone">Phone (optional)</Label>
          <Input id="demo-phone" name="phone" type="tel" autoComplete="tel" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_6rem]">
        <div className="space-y-2">
          <Label htmlFor="demo-agency">Agency</Label>
          <Input id="demo-agency" name="agency" autoComplete="organization" placeholder="Springfield Police Department" required />
          <FieldError state={state} name="agency" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="demo-state">State</Label>
          <Input id="demo-state" name="state" maxLength={2} placeholder="UT" className="uppercase" />
          <FieldError state={state} name="state" />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="demo-officers">Sworn officers (optional)</Label>
        <NativeSelect id="demo-officers" name="officers" defaultValue="">
          <option value="">Choose</option>
          {Object.entries(OFFICER_RANGES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="space-y-2">
        <Label htmlFor="demo-message">What would you like to see? (optional)</Label>
        <Textarea id="demo-message" name="message" rows={3} maxLength={4000} placeholder="We run two academy classes a year and want FTOs to grade report writing the same way." />
        <FieldError state={state} name="message" />
      </div>
      <FormMessage state={state} />
      <Button type="submit" disabled={pending} className="w-full sm:w-auto">
        {pending && <Loader2Icon className="animate-spin" aria-hidden />}
        {pending ? "Sending…" : "Request a demo"}
      </Button>
      <p className="text-xs text-muted-foreground">We use these details only to arrange your demo.</p>
    </form>
  );
}
