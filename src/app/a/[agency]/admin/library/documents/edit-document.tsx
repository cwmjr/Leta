"use client";

import { useState } from "react";
import { PencilIcon } from "lucide-react";
import { toast } from "sonner";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_TITLE, MAX_VERSION } from "@/lib/library/document-details";
import type { StandardsDocument } from "@/lib/library/types";
import { initialActionState, type ActionState } from "@/lib/types";

type Props = {
  document: Pick<StandardsDocument, "id" | "title" | "version_label" | "effective_on" | "revised_on">;
  action: (id: string, prev: ActionState, formData: FormData) => Promise<ActionState>;
};

/** Corrects what was read from a document: its title, version and dates. */
export function EditDocumentDialog({ document: d, action }: Props) {
  const [open, setOpen] = useState(false);
  const [state, form] = useActionForm(async (prev, formData) => {
    const result = await action(d.id, prev, formData);
    if (!result.ok) return result;
    toast.success(result.message ?? "Saved.");
    setOpen(false);
    return initialActionState;
  });
  const field = (name: string) => `doc-${name}-${d.id}`;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Edit ${d.title}`} />}>
        <PencilIcon aria-hidden />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit Document Details</DialogTitle>
          <DialogDescription>Read from the document. Correct anything that&apos;s wrong or missing.</DialogDescription>
        </DialogHeader>
        <form {...form} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor={field("title")}>Title</Label>
            <Input id={field("title")} name="title" defaultValue={d.title} maxLength={MAX_TITLE} required />
            <FieldError state={state} name="title" />
          </div>
          <div className="space-y-2">
            <Label htmlFor={field("version")}>Version</Label>
            <Input id={field("version")} name="versionLabel" defaultValue={d.version_label} maxLength={MAX_VERSION} />
            <FieldError state={state} name="versionLabel" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={field("effective")}>Effective date</Label>
              <Input id={field("effective")} name="effectiveOn" type="date" defaultValue={d.effective_on ?? ""} />
              <FieldError state={state} name="effectiveOn" />
            </div>
            <div className="space-y-2">
              <Label htmlFor={field("revised")}>Revised date</Label>
              <Input id={field("revised")} name="revisedOn" type="date" defaultValue={d.revised_on ?? ""} />
              <FieldError state={state} name="revisedOn" />
            </div>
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
