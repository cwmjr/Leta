"use client";

import { useState, useTransition } from "react";
import { CheckIcon, Loader2Icon, PlusIcon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage } from "@/components/forms/form-message";
import type { ActionState } from "@/lib/types";
import type { TrainingSuggestion } from "@/lib/law/suggest";
import type { CitationState, SuggestState } from "./actions";

type Props = {
  addStatutes: (ids: string[]) => Promise<ActionState>;
  addCase: (id: string) => Promise<ActionState>;
};

/** Each row saves on its own, so adding one doesn't hold up the others. */
function SuggestionRow({ suggestion: s, add }: { suggestion: TrainingSuggestion; add: () => Promise<ActionState> }) {
  const [added, setAdded] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <li className="flex items-start gap-3 px-3 py-2 text-sm">
      <div className="min-w-0 flex-1">
        <p>
          <span className="font-medium">{s.kind === "case" ? s.title : s.citation}</span> {s.kind === "case" ? s.citation : s.title}{" "}
          <Badge variant="secondary">{s.kind === "case" ? "Case" : "Statute"}</Badge>
        </p>
        <p className="text-muted-foreground">{s.reason}</p>
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pending || added}
        aria-label={`Add ${s.kind === "case" ? s.title : s.citation}`}
        onClick={() =>
          startTransition(async () => {
            const result = await add();
            if (result.ok) setAdded(true);
            else toast.error(result.message ?? "That didn't work.");
          })
        }
      >
        {added ? <CheckIcon aria-hidden /> : pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <PlusIcon aria-hidden />}
        {added ? "Added" : "Add"}
      </Button>
    </li>
  );
}

/** AI picks from the library; the admin adds what they agree with, one at a time. */
export function SuggestForm({ suggest, addStatutes, addCase }: Props & { suggest: (need: string) => Promise<SuggestState> }) {
  const [need, setNeed] = useState("");
  const [state, setState] = useState<SuggestState>({ ok: false });
  const [pending, startTransition] = useTransition();

  return (
    <section className="space-y-3 rounded-xl border bg-card p-4" aria-labelledby="suggest-title">
      <div className="space-y-1">
        <h2 id="suggest-title" className="font-medium">
          Ask AI for suggestions
        </h2>
        <p className="text-sm text-muted-foreground">Say what you want to train on. AI picks from the law in your library and says why. You decide what to add.</p>
      </div>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          startTransition(async () => {
            setState(await suggest(need));
          });
        }}
      >
        <Label htmlFor="need" className="sr-only">
          What you want to train on
        </Label>
        <Textarea id="need" value={need} onChange={(e) => setNeed(e.target.value)} rows={2} maxLength={1000} placeholder="Patrol response to domestic violence calls, including when an arrest is required" disabled={pending} />
        <Button type="submit" variant="outline" disabled={pending || need.trim().length < 5}>
          {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
          {pending ? "Looking through your library…" : "Suggest (about 10¢)"}
        </Button>
      </form>
      <FormMessage state={state.ok ? { ok: false } : state} />
      {state.ok && state.suggestions && (
        <div aria-live="polite">
          {state.suggestions.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {state.searched ? "AI didn't find anything in your library that fits and isn't already in your training set." : "Nothing in your library matches that, or it's all in your training set already."}
            </p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {state.suggestions.map((s) => (
                <SuggestionRow key={s.id} suggestion={s} add={() => (s.kind === "case" ? addCase(s.id) : addStatutes([s.id]))} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export function PasteCitationsForm({ addByCitation, addStatutes }: Pick<Props, "addStatutes"> & { addByCitation: (text: string) => Promise<CitationState> }) {
  const [text, setText] = useState("");
  const [state, setState] = useState<CitationState>({ ok: false });
  const [pending, startTransition] = useTransition();
  const leftovers = [...(state.missing ?? []), ...(state.unreadable ?? [])];

  return (
    <section className="space-y-3 rounded-xl border bg-card p-4" aria-labelledby="paste-title">
      <div className="space-y-1">
        <h2 id="paste-title" className="font-medium">
          Paste a list of citations
        </h2>
        <p className="text-sm text-muted-foreground">One per line or separated by commas. Elassan finds each section in your library.</p>
      </div>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          startTransition(async () => {
            const result = await addByCitation(text);
            setState(result);
            if (result.ok && result.message) toast.success(result.message);
            // Keep only what still needs attention.
            if (result.ok) setText([...(result.missing ?? []), ...(result.unreadable ?? [])].join("\n"));
          });
        }}
      >
        <Label htmlFor="citations" className="sr-only">
          Citations
        </Label>
        <Textarea id="citations" value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder={"76-5-102, 76-5-103\n§ 77-36-2.2"} className="max-h-60 font-mono text-xs" disabled={pending} />
        <Button type="submit" variant="outline" disabled={pending || !text.trim()}>
          {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <PlusIcon aria-hidden />}
          Add sections
        </Button>
      </form>
      <FormMessage state={state.ok ? { ok: false } : state} />
      {leftovers.length > 0 && (
        <p className="text-sm text-muted-foreground" role="status">
          Not found in your library: {leftovers.join(", ")}. Check the numbers, or add the code they&apos;re in on the Law page.
        </p>
      )}
      {state.ambiguous?.map((a) => (
        <div key={a.number} className="space-y-1 text-sm">
          <p>More than one code has a section {a.number}. Which did you mean?</p>
          <div className="flex flex-wrap gap-2">
            {a.options.map((o) => (
              <Button
                key={o.id}
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const result = await addStatutes([o.id]);
                    if (!result.ok) toast.error(result.message ?? "That didn't work.");
                    else {
                      toast.success(result.message ?? "Added.");
                      setState((s) => ({ ...s, ambiguous: s.ambiguous?.filter((x) => x.number !== a.number) }));
                    }
                  })
                }
              >
                {o.citation} {o.heading} ({o.source})
              </Button>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
