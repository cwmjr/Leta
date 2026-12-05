import { AlertCircleIcon, CheckCircle2Icon } from "lucide-react";
import type { ActionState } from "@/lib/types";
import { cn } from "@/lib/utils";

export function FormMessage({ state, className }: { state: ActionState; className?: string }) {
  if (!state.message) return null;
  const Icon = state.ok ? CheckCircle2Icon : AlertCircleIcon;
  return (
    <p
      role={state.ok ? "status" : "alert"}
      className={cn(
        "flex items-start gap-2 rounded-md px-3 py-2 text-sm",
        state.ok
          ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
          : "bg-destructive/10 text-destructive",
        className,
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{state.message}</span>
    </p>
  );
}

export function FieldError({ state, name }: { state: ActionState; name: string }) {
  const error = state.fieldErrors?.[name];
  if (!error) return null;
  return (
    <p role="alert" className="text-xs text-destructive">
      {error}
    </p>
  );
}
