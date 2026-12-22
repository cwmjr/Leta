"use client";

import { useTransition } from "react";
import { Loader2Icon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { splitQuestion, useConfirm } from "@/components/ui/confirm";
import type { ActionState } from "@/lib/types";

type Props = Omit<React.ComponentProps<typeof Button>, "onClick" | "action"> & {
  action: () => Promise<ActionState>;
  /** Asked first, as "Question? What follows from it."; omit to run straight away. */
  confirm?: string;
  /** The button in that dialog that goes ahead. Defaults to the label, or its verb alone on an icon button: the question already has the name. */
  confirmLabel?: string;
  label: string;
  /** Icon-only trash button when no children are given. */
  children?: React.ReactNode;
};

/** Runs a bound Server Action after an optional confirmation and reports the result as a toast. */
export function ConfirmActionButton({ action, confirm, confirmLabel, label, children, variant, size, ...props }: Props) {
  const [pending, startTransition] = useTransition();
  const ask = useConfirm();
  return (
    <Button
      type="button"
      variant={variant ?? (children ? "outline" : "ghost")}
      size={size ?? (children ? "sm" : "icon-sm")}
      aria-label={children ? undefined : label}
      disabled={pending || props.disabled}
      onClick={async () => {
        if (confirm) {
          const sure = await ask({ ...splitQuestion(confirm), confirm: confirmLabel ?? (children ? label : label.split(" ")[0]), destructive: !children || /^(delete|remove|discard|dismiss)/i.test(label) });
          if (!sure) return;
        }
        startTransition(async () => {
          const result = await action();
          if (result.ok) toast.success(result.message ?? "Done.");
          else toast.error(result.message ?? "That didn't work.");
        });
      }}
      {...props}
    >
      {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : !children && <Trash2Icon aria-hidden />}
      {children}
    </Button>
  );
}
