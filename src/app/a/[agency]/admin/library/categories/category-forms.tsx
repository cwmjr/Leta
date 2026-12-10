"use client";

import { useEffect, useState } from "react";
import { PencilIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import { initialActionState, type ActionState } from "@/lib/types";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/** Toasts on success. useActionForm clears the form then. */
function useAddForm(action: Action) {
  const [state, form] = useActionForm(action);
  useEffect(() => {
    if (state.ok && state.message) toast.success(state.message);
  }, [state]);
  return [state, form] as const;
}

export function CreateCategoryForm({ action }: { action: Action }) {
  const [state, form] = useAddForm(action);
  return (
    <form {...form} className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
      <div className="space-y-2">
        <Label htmlFor="cat-name">Category</Label>
        <Input id="cat-name" name="name" placeholder="Domestic Violence" required />
        <FieldError state={state} name="name" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="cat-desc">Description (optional)</Label>
        <Input id="cat-desc" name="description" placeholder="Calls involving family or household members" />
      </div>
      <SubmitButton pendingLabel="Adding…">Add category</SubmitButton>
      {!state.ok && <FormMessage state={state} className="sm:col-span-3" />}
    </form>
  );
}

export function EditCategoryDialog({
  action,
  name,
  description,
}: {
  action: Action;
  name: string;
  description: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, form] = useActionForm(async (prev: ActionState, formData: FormData) => {
    const result = await action(prev, formData);
    if (result.ok) {
      toast.success(result.message ?? "Saved.");
      setOpen(false);
      return initialActionState;
    }
    return result;
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Edit ${name}`} />}>
        <PencilIcon aria-hidden />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit Category</DialogTitle>
        </DialogHeader>
        <form {...form} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="edit-cat-name">Name</Label>
            <Input id="edit-cat-name" name="name" defaultValue={name} required />
            <FieldError state={state} name="name" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-cat-desc">Description</Label>
            <Textarea id="edit-cat-desc" name="description" defaultValue={description} rows={3} />
          </div>
          {!state.ok && <FormMessage state={state} />}
          <DialogFooter>
            <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CreateEventTagForm({ action }: { action: Action }) {
  const [state, form] = useAddForm(action);
  return (
    <form {...form} className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end">
      <div className="space-y-2">
        <Label htmlFor="tag-label">Event</Label>
        <Input id="tag-label" name="label" placeholder="Vehicle impound" required />
        <FieldError state={state} name="label" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="tag-key">Key (optional)</Label>
        <Input id="tag-key" name="key" placeholder="impound" className="font-mono" />
        <FieldError state={state} name="key" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="tag-desc">Description (optional)</Label>
        <Input id="tag-desc" name="description" placeholder="Any time a vehicle is towed or stored" />
      </div>
      <SubmitButton pendingLabel="Adding…">Add event</SubmitButton>
      {!state.ok && <FormMessage state={state} className="sm:col-span-4" />}
    </form>
  );
}
