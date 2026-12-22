"use client";

import { useId, useState, useTransition } from "react";
import { ChevronDownIcon, Loader2Icon, SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Found, FoundParts } from "@/lib/learn/choose";
import { MAX_PICKS, PART_LABELS, type SourcePart } from "@/lib/learn/recipe";
import { cn } from "@/lib/utils";

export type Picks = Record<SourcePart, Found[]>;
export const NO_PICKS: Picks = { law: [], cases: [], policy: [], forms: [] };

type Props = {
  /** The ticked parts that come out of the library. */
  parts: SourcePart[];
  picks: Picks;
  onChange: (picks: Picks) => void;
  /** What the lesson is about, to search for first. */
  intent: string;
  find: (query: string) => Promise<{ found?: FoundParts; message?: string }>;
  disabled?: boolean;
};

const nameOf = (part: SourcePart, item: Found) => (part === "law" && item.hint ? `${item.label} ${item.hint}` : item.label);

/**
 * Which statutes, cases, policy and forms the lesson uses. Left alone, Elassan picks what fits. Opened, it lists what the
 * library has, the best matches for the lesson first; anything ticked under a part is all the lesson uses of it.
 */
export function SourceChooser({ parts, picks, onChange, intent, find, disabled }: Props) {
  const panel = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<FoundParts | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const search = (text: string) =>
    startTransition(async () => {
      setMessage(null);
      const result = await find(text).catch(() => ({ message: "The connection was lost. Try again." }) as { found?: FoundParts; message?: string });
      if (result.found) setFound(result.found);
      else setMessage(result.message ?? "The search didn't work. Try again.");
    });
  const toggle = () => {
    if (!open && !found) search(intent);
    setOpen(!open);
  };

  const chosen = parts.filter((p) => picks[p].length > 0);
  const free = parts.filter((p) => picks[p].length === 0);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-60 flex-1 text-sm">
          <p className="font-medium">What it uses from your library</p>
          {/* While the lists are open they say this themselves, and adding lines here would move them under the pointer. */}
          {!open &&
            chosen.map((p) => (
              <p key={p} className="text-muted-foreground">
                <span className="font-medium text-foreground">{PART_LABELS[p]}:</span> {picks[p].map((i) => nameOf(p, i)).join("; ")}
              </p>
            ))}
          {(open || free.length > 0) && (
            <p className="text-muted-foreground">{open ? "Tick what the lesson should use." : chosen.length ? `Elassan picks the rest: ${free.map((p) => PART_LABELS[p].toLowerCase()).join(", ")}.` : "Elassan picks what fits."}</p>
          )}
        </div>
        <Button type="button" variant="outline" size="sm" aria-expanded={open} aria-controls={panel} onClick={toggle} disabled={disabled}>
          {open ? "Done choosing" : chosen.length ? "Change" : "Choose it yourself"}
          <ChevronDownIcon className={cn("transition-transform", open && "rotate-180")} aria-hidden />
        </Button>
      </div>

      <div id={panel} hidden={!open} className="space-y-4 rounded-lg border bg-muted/40 p-4">
        {/* Not a form: this sits inside the builder, and Enter here should only search. */}
        <div className="flex gap-2" role="search">
          <Input
            aria-label="Search your library"
            placeholder="Search your library: tow, lane, inventory…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              if (!pending) search(query.trim() || intent);
            }}
            maxLength={300}
            disabled={disabled}
          />
          <Button type="button" variant="outline" onClick={() => search(query.trim() || intent)} disabled={disabled || pending}>
            {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <SearchIcon aria-hidden />}
            Search
          </Button>
        </div>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {pending ? "Looking through your library…" : (message ?? "Best matches come first. Tick anything in a list and the lesson uses only that from it. Leave a list alone and Elassan picks.")}
        </p>
        {found && (
          <div className={cn("grid items-start gap-4 md:grid-cols-2", pending && "opacity-60")}>
            {parts.map((part) => (
              <PartList key={part} part={part} found={found[part]} picks={picks[part]} onChange={(list) => onChange({ ...picks, [part]: list })} disabled={disabled} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function PartList({ part, found, picks, onChange, disabled }: { part: SourcePart; found: Found[]; picks: Found[]; onChange: (picks: Found[]) => void; disabled?: boolean }) {
  const full = picks.length >= MAX_PICKS[part];
  // What's ticked stays in view when another search doesn't find it.
  const items = [...picks.filter((p) => !found.some((f) => f.id === p.id)), ...found];
  return (
    <fieldset className="space-y-1.5" disabled={disabled}>
      <legend className="text-sm font-medium">
        {PART_LABELS[part]}{" "}
        <span className="text-xs font-normal text-muted-foreground">{picks.length === 0 ? "Elassan picks" : `only ${picks.length === 1 ? "the one" : `the ${picks.length}`} ticked${full ? ", the most it can use" : ""}`}</span>
      </legend>
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">Nothing matches. Search for something else.</p>
      ) : (
        <ul className="max-h-56 divide-y overflow-y-auto rounded-lg border bg-card">
          {items.map((item) => {
            const on = picks.some((p) => p.id === item.id);
            return (
              <li key={item.id}>
                <label className="flex cursor-pointer items-start gap-2.5 px-3 py-2 text-sm hover:bg-accent/40 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={!on && full}
                    onChange={(e) => onChange(e.target.checked ? [...picks, item] : picks.filter((p) => p.id !== item.id))}
                    className="mt-0.5 size-4 shrink-0 accent-primary"
                  />
                  <span className="min-w-0">
                    <span className="block font-medium">{item.label}</span>
                    {item.hint && <span className="line-clamp-2 block text-xs text-muted-foreground">{item.hint}</span>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </fieldset>
  );
}
