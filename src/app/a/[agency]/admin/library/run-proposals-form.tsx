"use client";

import { useMemo, useState, useTransition } from "react";
import { Loader2Icon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/forms/form-message";
import { MODELS, formatUsd, roughTokens } from "@/lib/ai/models";
import { MAX_PROPOSAL_CHARS, estimateProposalCost } from "@/lib/library/proposals";
import type { ActionState } from "@/lib/types";

type Doc = { id: string; title: string; char_count: number; doc_type_label: string };

export function RunProposalsForm({ documents, run }: { documents: Doc[]; run: (ids: string[]) => Promise<ActionState> }) {
  const [selected, setSelected] = useState<string[]>(() => documents.map((d) => d.id));
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<ActionState>({ ok: false });

  const chars = useMemo(() => documents.filter((d) => selected.includes(d.id)).reduce((n, d) => n + d.char_count, 0), [documents, selected]);
  const estimate = estimateProposalCost(chars);
  const tooLong = chars > MAX_PROPOSAL_CHARS;

  return (
    <form
      className="space-y-3 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setState({ ok: false });
          const result = await run(selected);
          if (result.ok) toast.success(result.message ?? "Done.");
          else setState(result);
        });
      }}
    >
      <fieldset className="space-y-2" disabled={pending}>
        <legend className="text-sm font-medium">Documents to read</legend>
        <ul className="space-y-1">
          {documents.map((d) => (
            <li key={d.id}>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={selected.includes(d.id)}
                  onChange={(e) => setSelected((s) => (e.target.checked ? [...s, d.id] : s.filter((x) => x !== d.id)))}
                />
                <span className="min-w-0 flex-1 truncate">{d.title}</span>
                <span className="text-xs text-muted-foreground">
                  {d.doc_type_label} ·{" "}
                  {roughTokens(d.char_count) < 1000
                    ? "under 1k tokens"
                    : `about ${Math.round(roughTokens(d.char_count) / 1000)}k tokens`}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <FormMessage state={state} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || selected.length === 0 || tooLong}>
          {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
          {pending ? "Reading your documents…" : "Suggest from these documents"}
        </Button>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {tooLong
            ? "That's too much to read together. Choose fewer, or set up a long manual on its own under Build, Policy."
            : pending
              ? "This usually takes one to three minutes. You can leave this page open."
              : `About ${formatUsd(estimate)} with ${MODELS.libraryProposals.split("/")[1]}. Nothing changes until you accept a suggestion.`}
        </p>
      </div>
    </form>
  );
}
