import { TriangleAlertIcon } from "lucide-react";
import { formatUsd } from "@/lib/ai/models";
import { budgetState } from "@/lib/insights/mastery";
import type { Agency } from "@/lib/types";

/** What AI has cost this month, next to anything that spends more. Says so when it's nearly or all gone. */
export function AiBudget({ agency, spent }: { agency: Pick<Agency, "ai_monthly_budget_usd">; spent: number }) {
  const budget = Number(agency.ai_monthly_budget_usd);
  const state = budgetState(spent, budget);
  return (
    <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
      {state !== "ok" && <TriangleAlertIcon className={state === "out" ? "size-4 text-destructive" : "size-4 text-amber-600"} aria-hidden />}
      <span>
        AI this month: {formatUsd(spent)} of {formatUsd(budget)}
        {state !== "ok" && <span className="font-medium text-foreground">{state === "out" ? ". Used up, so AI is off" : ". Almost used up"}</span>}
      </span>
    </p>
  );
}
