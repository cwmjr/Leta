"use client";

import { useState, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { FormMessage } from "@/components/forms/form-message";
import type { ActionState } from "@/lib/types";

/** Starts a scenario, after its rules have been read. Without rules (practice) it starts right away. */
export function StartButton({ title, rules, timed, again, start }: { title: string; rules: string[]; timed: boolean; again: boolean; start: () => Promise<ActionState> }) {
  const [state, setState] = useState<ActionState>({ ok: false });
  const [pending, startTransition] = useTransition();
  const label = again ? "Try again" : "Start";
  const go = () =>
    startTransition(async () => {
      const result = await start();
      // It only comes back when something went wrong; otherwise it goes to the scenario.
      if (result) setState(result);
    });
  if (!rules.length) {
    return (
      <div className="space-y-1 text-right">
        <Button type="button" size="sm" variant={again ? "outline" : "default"} disabled={pending} onClick={go} aria-label={`${label}: ${title}`}>
          {pending && <Loader2Icon className="animate-spin" aria-hidden />}
          {label}
        </Button>
        {state.message && <p className="text-xs text-destructive">{state.message}</p>}
      </div>
    );
  }
  // The name starts with the words on the button, so people who use voice control can say them.
  const open = again ? "See rules and try again" : "See rules and start";
  return (
    <Dialog>
      <DialogTrigger render={<Button type="button" size="sm" variant={again ? "outline" : "default"} aria-label={`${open}: ${title}`} />}>{open}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Before you start:</DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-1.5 pl-5 text-sm">
          {rules.map((r) => (
            <li key={r}>{r}</li>
          ))}
          <li>Your work saves by itself while you type</li>
          {timed && <li>When the timer runs out, your last saved work is submitted.</li>}
          <li>Never enter real case information or criminal justice information</li>
        </ul>
        <FormMessage state={state} />
        <DialogFooter>
          <Button type="button" disabled={pending} onClick={go}>
            {pending && <Loader2Icon className="animate-spin" aria-hidden />}
            {timed ? "Start test and timer" : "Start scenario"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
