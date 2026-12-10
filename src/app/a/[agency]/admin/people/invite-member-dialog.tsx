"use client";

import { useState } from "react";
import { UserPlusIcon } from "lucide-react";
import { toast } from "sonner";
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
import { NativeSelect } from "@/components/ui/native-select";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import { initialActionState, type ActionState, type Cohort, type MemberRole } from "@/lib/types";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

export function InviteMemberDialog({ action, cohorts, ftos = [] }: { action: Action; cohorts: Cohort[]; /** To pair a new trainee with straight away. */ ftos?: { userId: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<MemberRole>("trainee");
  const [state, form] = useActionForm(async (prev: ActionState, formData: FormData) => {
    const result = await action(prev, formData);
    if (result.ok) {
      toast.success(result.message ?? "Invitation sent.");
      setRole("trainee");
      setOpen(false);
      return initialActionState;
    }
    return result;
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={buttonVariants()}>
        <UserPlusIcon aria-hidden />
        Invite people
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite Someone</DialogTitle>
          <DialogDescription>
            They&apos;ll get an email to set a password. Anyone who already has an Elassan login is
            added right away.
          </DialogDescription>
        </DialogHeader>
        <form {...form} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="invite-name">Full name</Label>
            <Input id="invite-name" name="fullName" autoComplete="off" required />
            <FieldError state={state} name="fullName" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="invite-email">Email</Label>
            <Input id="invite-email" name="email" type="email" autoComplete="off" required />
            <FieldError state={state} name="email" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="invite-role">Role</Label>
              <NativeSelect
                id="invite-role"
                name="role"
                value={role}
                onChange={(e) => setRole(e.target.value as MemberRole)}
              >
                <option value="trainee">Trainee</option>
                <option value="fto">FTO</option>
                <option value="admin">Agency admin</option>
              </NativeSelect>
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-badge">Badge / cadet #</Label>
              <Input id="invite-badge" name="badgeNumber" autoComplete="off" />
            </div>
          </div>
          {role === "trainee" && ftos.length > 0 && (
            <div className="space-y-2">
              <Label htmlFor="invite-fto">FTO</Label>
              <NativeSelect id="invite-fto" name="ftoUserId" defaultValue={ftos.length === 1 ? ftos[0].userId : ""}>
                <option value="">Choose later</option>
                {ftos.map((f) => (
                  <option key={f.userId} value={f.userId}>
                    {f.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          {role === "trainee" && (
            <div className="space-y-2">
              <Label htmlFor="invite-cohort">Cohort</Label>
              <NativeSelect id="invite-cohort" name="cohortId" defaultValue="">
                <option value="">No cohort</option>
                {cohorts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          {!state.ok && <FormMessage state={state} />}
          <DialogFooter>
            <SubmitButton pendingLabel="Sending…">Send invitation</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
