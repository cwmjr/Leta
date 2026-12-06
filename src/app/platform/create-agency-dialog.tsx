"use client";

import { useActionState, useState } from "react";
import { PlusIcon } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { initialActionState, type ActionState } from "@/lib/types";
import { slugify } from "@/lib/url";

export function CreateAgencyDialog({
  action,
  demoExists,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  demoExists: boolean;
}) {
  const [state, formAction] = useActionState(action, initialActionState);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [isDemo, setIsDemo] = useState(false);

  return (
    <Dialog>
      <DialogTrigger className={buttonVariants()}>
        <PlusIcon aria-hidden />
        New agency
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Create an Agency</DialogTitle>
          <DialogDescription>
            The agency gets its own private training site. Its first admin invites everyone else.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="agency-name">Agency name</Label>
            <Input
              id="agency-name"
              name="name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!slugTouched) setSlug(slugify(e.target.value));
              }}
              placeholder="Springfield Police Department"
              required
            />
            <FieldError state={state} name="name" />
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_6rem]">
            <div className="space-y-2">
              <Label htmlFor="agency-slug">Web address</Label>
              <div className="flex items-center gap-1 text-sm text-muted-foreground">
                /a/
                <Input
                  id="agency-slug"
                  name="slug"
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value);
                  }}
                  className="font-mono"
                  required
                />
              </div>
              <FieldError state={state} name="slug" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="agency-state">State</Label>
              <Input id="agency-state" name="state" maxLength={2} placeholder="UT" className="uppercase" />
              <FieldError state={state} name="state" />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="agency-jurisdiction">Jurisdiction (optional)</Label>
            <Input id="agency-jurisdiction" name="jurisdiction" placeholder="City of Springfield" />
          </div>

          {!demoExists && (
            <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
              <input
                type="checkbox"
                name="isDemo"
                checked={isDemo}
                onChange={(e) => setIsDemo(e.target.checked)}
                className="mt-0.5 size-4 accent-primary"
              />
              <span>
                <span className="font-medium">This is the demo agency</span>
                <span className="block text-muted-foreground">
                  Only the demo agency can share lessons by public link. You&apos;ll be its admin. Use
                  fictional policy and forms only.
                </span>
              </span>
            </label>
          )}

          <fieldset className="space-y-3 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">
              First agency admin{isDemo ? " (optional)" : ""}
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="admin-name">Full name</Label>
                <Input id="admin-name" name="adminName" required={!isDemo} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="admin-email">Email</Label>
                <Input id="admin-email" name="adminEmail" type="email" required={!isDemo} />
              </div>
            </div>
            <FieldError state={state} name="adminEmail" />
          </fieldset>

          <FormMessage state={state} />
          <DialogFooter>
            <SubmitButton pendingLabel="Creating…">Create agency</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
