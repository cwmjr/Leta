"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { MailIcon, MoreHorizontalIcon, PencilIcon, UserCheckIcon, UserXIcon } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import {
  initialActionState,
  type ActionState,
  type Cohort,
  type MemberRole,
  type MemberStatus,
} from "@/lib/types";

type Member = {
  id: string;
  name: string;
  role: MemberRole;
  status: MemberStatus;
  cohortId: string | null;
  badgeNumber: string | null;
  isSelf: boolean;
};

type FormAction = (prev: ActionState, formData: FormData) => Promise<ActionState>;
type SimpleAction = () => Promise<ActionState>;

export function MemberActions({
  member,
  cohorts,
  updateAction,
  disableAction,
  enableAction,
  resendAction,
}: {
  member: Member;
  cohorts: Cohort[];
  updateAction: FormAction;
  disableAction: SimpleAction;
  enableAction: SimpleAction;
  resendAction: SimpleAction;
}) {
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();

  function run(action: SimpleAction) {
    startTransition(async () => {
      const result = await action();
      if (result.ok) toast.success(result.message ?? "Done.");
      else toast.error(result.message ?? "Something went wrong.");
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
          aria-label={`Actions for ${member.name}`}
          disabled={pending}
        >
          <MoreHorizontalIcon aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onClick={() => setEditing(true)}>
            <PencilIcon aria-hidden />
            Edit role and details
          </DropdownMenuItem>
          {member.status === "invited" && (
            <DropdownMenuItem onClick={() => run(resendAction)}>
              <MailIcon aria-hidden />
              Resend invitation
            </DropdownMenuItem>
          )}
          {!member.isSelf && (
            <>
              <DropdownMenuSeparator />
              {member.status === "disabled" ? (
                <DropdownMenuItem onClick={() => run(enableAction)}>
                  <UserCheckIcon aria-hidden />
                  Restore access
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem variant="destructive" onClick={() => run(disableAction)}>
                  <UserXIcon aria-hidden />
                  Remove access
                </DropdownMenuItem>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {editing && (
        <EditMemberDialog
          member={member}
          cohorts={cohorts}
          action={updateAction}
          onClose={() => setEditing(false)}
        />
      )}
    </>
  );
}

function EditMemberDialog({
  member,
  cohorts,
  action,
  onClose,
}: {
  member: Member;
  cohorts: Cohort[];
  action: FormAction;
  onClose: () => void;
}) {
  const [role, setRole] = useState<MemberRole>(member.role);
  const [state, formAction] = useActionState(action, initialActionState);

  useEffect(() => {
    if (state.ok) {
      toast.success(state.message ?? "Saved.");
      onClose();
    }
  }, [state, onClose]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit {member.name}</DialogTitle>
          <DialogDescription>Change their role, cohort or badge number.</DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-4">
          <input type="hidden" name="membershipId" value={member.id} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={`role-${member.id}`}>Role</Label>
              <NativeSelect
                id={`role-${member.id}`}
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
              <Label htmlFor={`badge-${member.id}`}>Badge / cadet #</Label>
              <Input
                id={`badge-${member.id}`}
                name="badgeNumber"
                defaultValue={member.badgeNumber ?? ""}
                autoComplete="off"
              />
            </div>
          </div>
          {role === "trainee" && (
            <div className="space-y-2">
              <Label htmlFor={`cohort-${member.id}`}>Cohort</Label>
              <NativeSelect id={`cohort-${member.id}`} name="cohortId" defaultValue={member.cohortId ?? ""}>
                <option value="">No cohort</option>
                {cohorts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          {role !== member.role && member.role === "fto" && (
            <p className="text-xs text-muted-foreground">
              Changing an FTO&apos;s role removes their trainee pairings.
            </p>
          )}
          {!state.ok && <FormMessage state={state} />}
          <DialogFooter>
            <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
