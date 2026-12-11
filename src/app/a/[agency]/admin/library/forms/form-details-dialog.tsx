"use client";

import { useState } from "react";
import { PencilIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import type { DepartmentForm } from "@/lib/library/types";
import { initialActionState, type ActionState } from "@/lib/types";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

export function FormDetailsDialog({
  action,
  documents,
  form,
}: {
  action: Action;
  documents: { id: string; title: string }[];
  form?: DepartmentForm;
}) {
  const [open, setOpen] = useState(false);
  const [state, formProps] = useActionForm(async (prev: ActionState, formData: FormData) => {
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
      {form ? (
        <DialogTrigger render={<Button variant="outline" size="sm" />}>
          <PencilIcon aria-hidden />
          Edit details
        </DialogTrigger>
      ) : (
        <DialogTrigger className={buttonVariants()}>
          <PlusIcon aria-hidden />
          New form
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{form ? "Form Details" : "New Form"}</DialogTitle>
          {!form && (
            <DialogDescription>Next you&apos;ll upload the blank form and place its fillable cells.</DialogDescription>
          )}
        </DialogHeader>
        <form {...formProps} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
            <div className="space-y-2">
              <Label htmlFor="form-name">Name</Label>
              <Input id="form-name" name="name" defaultValue={form?.name} placeholder="Vehicle Storage Form" required />
              <FieldError state={state} name="name" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="form-code">Short code</Label>
              <Input id="form-code" name="code" defaultValue={form?.code} placeholder="LAVNS" />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="form-policy">Policy behind it (optional)</Label>
            <NativeSelect id="form-policy" name="policyDocumentId" defaultValue={form?.policy_document_id ?? ""}>
              <option value="">None</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-2">
            <Label htmlFor="form-desc">When it&apos;s used (optional)</Label>
            <Textarea
              id="form-desc"
              name="description"
              defaultValue={form?.description}
              rows={3}
              placeholder="Completed by the arresting officer after any domestic violence arrest or warrant service."
            />
          </div>
          {!state.ok && <FormMessage state={state} />}
          <DialogFooter>
            <SubmitButton pendingLabel="Saving…">{form ? "Save" : "Create form"}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
