"use client";

import { useState, useTransition } from "react";
import { Loader2Icon, SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormMessage } from "@/components/forms/form-message";
import type { SearchState } from "./actions";

/** Search box over the indexed documents: shows the passages the AI would cite for a question. */
export function DocumentSearch({ search }: { search: (query: string) => Promise<SearchState> }) {
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<SearchState>({ ok: false });
  const [query, setQuery] = useState("");

  return (
    <section className="space-y-3 rounded-xl border bg-card p-4" aria-labelledby="doc-search-title">
      <div className="space-y-1">
        <h2 id="doc-search-title" className="font-medium">
          Search Your Documents
        </h2>
        <p className="text-sm text-muted-foreground">
          Ask the way a trainee would, for example &ldquo;when do I have to inventory a towed car?&rdquo; These are the
          passages the AI reads and quotes when it drafts setup, lessons and scenarios.
        </p>
      </div>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          startTransition(async () => setState(await search(query)));
        }}
      >
        <div className="min-w-60 flex-1 space-y-2">
          <Label htmlFor="doc-search" className="sr-only">
            Search
          </Label>
          <Input
            id="doc-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="What does policy say about…"
            maxLength={500}
          />
        </div>
        <Button type="submit" variant="outline" disabled={pending || query.trim().length < 2}>
          {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <SearchIcon aria-hidden />}
          Search
        </Button>
      </form>
      <FormMessage state={state.ok ? { ok: false } : state} />
      {state.ok && state.hits && (
        <div className="space-y-2" aria-live="polite">
          {state.hits.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing matched. Try other words, or index more documents.</p>
          ) : (
            <>
              {!state.semantic && (
                <p className="text-xs text-muted-foreground">Matched by keywords only. Search by meaning needs AI to be connected.</p>
              )}
              <ol className="space-y-2">
                {state.hits.map((hit) => (
                  <li key={hit.id} className="rounded-lg border bg-background p-3">
                    <p className="text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{hit.document_title}</span>
                      {hit.heading && ` › ${hit.heading}`}
                      {hit.page_from != null &&
                        ` · p. ${hit.page_from}${hit.page_to != null && hit.page_to !== hit.page_from ? `–${hit.page_to}` : ""}`}
                    </p>
                    <p className="mt-1 line-clamp-4 whitespace-pre-line text-sm">{hit.content}</p>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      )}
    </section>
  );
}
