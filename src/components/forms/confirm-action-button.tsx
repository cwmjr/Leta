"use client";

import { useTransition } from "react";
import { Loader2Icon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/lib/types";

type Props = Omit<React.ComponentProps<typeof Button>, "onClick" | "action"> & {
  action: () => Promise<ActionState>;
  /** Shown in a confirm() dialog first; omit to run straight away. */
  confirm?: string;
  label: string;
  /** Icon-only trash button when no children are given. */
  children?: React.ReactNode;
};

/** Runs a bound Server Action after an optional confirmation and reports the result as a toast. */
export function ConfirmActionButton({ action, confirm, label, children, variant, size, ...props }: Props) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant={variant ?? (children ? "outline" : "ghost")}
      size={size ?? (children ? "sm" : "icon-sm")}
      aria-label={children ? undefined : label}
      disabled={pending || props.disabled}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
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
