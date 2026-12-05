"use client";

import { useState } from "react";
import { UsersRoundIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { buttonVariants } from "@/components/ui/button";
import type { ActionState, Cohort } from "@/lib/types";
import { CreateCohortForm, DeleteCohortButton } from "../cohorts/cohort-forms";

const dates = (c: Cohort) => [c.starts_on, c.ends_on].filter(Boolean).join(" to ");

/** Cohorts are made and removed here; trainees are put in one from the table. */
export function CohortsDialog({ cohorts, counts, create, remove }: { cohorts: Cohort[]; counts: Record<string, number>; create: (prev: ActionState, formData: FormData) => Promise<ActionState>; remove: (id: string) => Promise<ActionState> }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={buttonVariants({ variant: "outline" })}>
        <UsersRoundIcon aria-hidden />
        Cohorts
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Cohorts</DialogTitle>
          <DialogDescription>Groups of trainees who start together, such as an academy class. Assign work to a whole cohort, and filter results by one.</DialogDescription>
        </DialogHeader>
        {cohorts.length > 0 && (
          <ul className="divide-y rounded-xl border text-sm">
            {cohorts.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{c.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {counts[c.id] === 1 ? "1 trainee" : `${counts[c.id] ?? 0} trainees`}
                    {dates(c) && ` · ${dates(c)}`}
                  </p>
                </div>
                <DeleteCohortButton name={c.name} action={() => remove(c.id)} />
              </li>
            ))}
          </ul>
        )}
        <CreateCohortForm action={create} />
      </DialogContent>
    </Dialog>
  );
}
