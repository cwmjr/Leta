"use client";

import { useState, useTransition } from "react";
import { Loader2Icon, SparklesIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage } from "@/components/forms/form-message";
import { formatUsd } from "@/lib/ai/models";
import { MAX_INSTRUCTION_CHARS } from "@/lib/learn/generate";
import type { ActionState } from "@/lib/types";

/** Asks AI to change something, with the cost shown first. */
export function RewriteDialog({ trigger, title, description, cost, optional, run }: { trigger: React.ReactElement; title: string; description: string; cost: number; optional?: boolean; run: (instruction: string) => Promise<ActionState> }) {
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [state, setState] = useState<ActionState>({ ok: false });
  const [pending, startTransition] = useTransition();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Closing wouldn't stop the run, so stay until it's back.
        if (!pending) setOpen(next);
        if (next) setState({ ok: false });
      }}
    >
      <DialogTrigger render={trigger} />
      <DialogContent className="sm:max-w-lg">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            startTransition(async () => {
              const result = await run(instruction);
              if (result.ok) {
                setOpen(false);
                setInstruction("");
              } else setState(result);
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="rewrite-instruction">What should change{optional ? " (optional)" : ""}</Label>
            <Textarea id="rewrite-instruction" rows={3} maxLength={MAX_INSTRUCTION_CHARS} value={instruction} disabled={pending} placeholder="Make the facts about a traffic stop at night." onChange={(e) => setInstruction(e.target.value)} />
          </div>
          <FormMessage state={state} />
          <DialogFooter className="items-center">
            <p className="flex-1 text-xs text-muted-foreground" aria-live="polite">
              {pending ? "Writing… Keep this page open." : `About ${formatUsd(cost)}.`}
            </p>
            <Button type="submit" disabled={pending || (!optional && !instruction.trim())}>
              {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
              {pending ? "Writing…" : "Write it"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
