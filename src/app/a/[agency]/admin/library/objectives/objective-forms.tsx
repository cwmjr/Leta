"use client";

import { useState } from "react";
import { PencilIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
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
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import { OBJECTIVE_KIND_LABELS, type Objective, type ObjectiveKind } from "@/lib/library/types";
import { initialActionState, type ActionState } from "@/lib/types";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

export function ObjectiveDialog({
  action,
  categories,
  objective,
}: {
  action: Action;
  categories: { id: string; name: string }[];
  objective?: Objective;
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
      {objective ? (
        <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Edit ${objective.code}`} />}>
          <PencilIcon aria-hidden />
        </DialogTrigger>
      ) : (
        <DialogTrigger className={buttonVariants()}>
          <PlusIcon aria-hidden />
          Add objective
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{objective ? `Edit ${objective.code}` : "Add an Objective"}</DialogTitle>
        </DialogHeader>
        <form {...form} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
            <div className="space-y-2">
              <Label htmlFor="obj-code">Code</Label>
              <Input id="obj-code" name="code" defaultValue={objective?.code} placeholder="DV-01" className="font-mono" required />
              <FieldError state={state} name="code" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="obj-kind">Kind</Label>
              <NativeSelect id="obj-kind" name="kind" defaultValue={objective?.kind ?? "report_writing"}>
                {(Object.keys(OBJECTIVE_KIND_LABELS) as ObjectiveKind[]).map((k) => (
                  <option key={k} value={k}>
                    {OBJECTIVE_KIND_LABELS[k]}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="obj-title">The trainee can…</Label>
            <Input
              id="obj-title"
              name="title"
              defaultValue={objective?.title}
              placeholder="Identify when a DV arrest requires the LAVNS form"
              required
            />
            <FieldError state={state} name="title" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="obj-category">Category</Label>
            <NativeSelect id="obj-category" name="categoryId" defaultValue={objective?.category_id ?? ""}>
              <option value="">No category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-2">
            <Label htmlFor="obj-desc">Notes (optional)</Label>
            <Textarea id="obj-desc" name="description" defaultValue={objective?.description} rows={3} />
          </div>
          {!state.ok && <FormMessage state={state} />}
          <DialogFooter>
            <SubmitButton pendingLabel="Saving…">{objective ? "Save" : "Add objective"}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
