"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { ChevronRightIcon, Loader2Icon, PlusIcon, SearchIcon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { buildOutline, filterSections, sectionsUnder, type OutlineNode } from "@/lib/law/outline";
import type { SectionListing } from "@/lib/law/types";
import type { ActionState } from "@/lib/types";

type Props = {
  sections: SectionListing[];
  /** Section pages live at `${hrefBase}/${id}`. */
  hrefBase: string;
  /** When given, sections can be ticked and added to the agency's training set. */
  training?: { selectedIds: string[]; add: (ids: string[]) => Promise<ActionState> };
};

/** A checkbox that shows a dash when only part of its group is ticked. */
function GroupCheckbox({ checked, partial, label, onChange }: { checked: boolean; partial: boolean; label: string; onChange: (on: boolean) => void }) {
  const ref = useRef<HTMLInputElement | null>(null);
  return (
    <input
      type="checkbox"
      ref={(el) => {
        ref.current = el;
        if (el) el.indeterminate = partial && !checked;
      }}
      checked={checked}
      aria-label={label}
      onChange={(e) => onChange(e.target.checked)}
      className="size-4 shrink-0 accent-primary"
    />
  );
}

export function SectionOutline({ sections, hrefBase, training }: Props) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const [pending, startTransition] = useTransition();

  const inTraining = useMemo(() => new Set(training?.selectedIds ?? []), [training?.selectedIds]);
  const visible = useMemo(() => filterSections(sections, query), [sections, query]);
  const root = useMemo(() => buildOutline(visible), [visible]);
  const filtering = query.trim() !== "";
  // Small codes and search results open up; in a large code the reader opens what they need.
  const openByDefault = (depth: number) => filtering || sections.length <= 40 || depth === 0;

  const pick = (ids: string[], on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      for (const id of ids) if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  function renderSection(s: SectionListing) {
    const selected = inTraining.has(s.id);
    return (
      <li key={s.id} className="flex items-start gap-2 py-1">
        {training &&
          (selected || s.removed_at ? (
            <span className="size-4 shrink-0" aria-hidden />
          ) : (
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-primary"
              checked={picked.has(s.id)}
              onChange={(e) => pick([s.id], e.target.checked)}
              aria-label={`Select ${s.citation} ${s.heading}`}
            />
          ))}
        <Link href={`${hrefBase}/${s.id}`} className="min-w-0 flex-1 text-sm hover:underline">
          <span className="font-mono text-xs">{s.number}</span> {s.heading}
        </Link>
        {s.removed_at && <Badge variant="destructive">No longer in the code</Badge>}
        {selected && <Badge variant="outline">In training</Badge>}
      </li>
    );
  }

  function renderNode(node: OutlineNode, depth: number) {
    const open = toggled.has(node.key) ? !openByDefault(depth) : openByDefault(depth);
    const pickable = training ? sectionsUnder(node).filter((s) => !inTraining.has(s.id) && !s.removed_at) : [];
    const pickedHere = pickable.filter((s) => picked.has(s.id)).length;
    return (
      <li key={node.key}>
        <div className="flex items-center gap-2 py-1">
          {training && pickable.length > 0 && (
            <GroupCheckbox
              checked={pickedHere === pickable.length}
              partial={pickedHere > 0}
              label={`Select everything in ${node.label}`}
              onChange={(on) => pick(pickable.map((s) => s.id), on)}
            />
          )}
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-1 rounded text-left text-sm font-medium hover:underline focus-visible:outline-2"
            aria-expanded={open}
            onClick={() =>
              setToggled((current) => {
                const next = new Set(current);
                if (!next.delete(node.key)) next.add(node.key);
                return next;
              })
            }
          >
            <ChevronRightIcon className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`} aria-hidden />
            <span className="min-w-0 truncate">{node.label}</span>
            <span className="ml-1 shrink-0 text-xs font-normal text-muted-foreground tabular-nums">{node.total}</span>
          </button>
        </div>
        {open && (
          <ul className="ml-2 border-l pl-4">
            {node.sections.map(renderSection)}
            {node.children.map((c) => renderNode(c, depth + 1))}
          </ul>
        )}
      </li>
    );
  }

  return (
    <div className="space-y-3">
      <div className="relative max-w-md">
        <Label htmlFor="outline-filter" className="sr-only">
          Filter sections
        </Label>
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input id="outline-filter" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter by number or heading" className="pl-8" />
      </div>
      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">No sections match &ldquo;{query}&rdquo;.</p>
      ) : (
        <ul className="rounded-xl border p-3">
          {root.sections.map(renderSection)}
          {root.children.map((c) => renderNode(c, 0))}
        </ul>
      )}
      {training && picked.size > 0 && (
        <div className="sticky bottom-4 flex flex-wrap items-center gap-3 rounded-xl border bg-background p-3 shadow-lg">
          <p className="flex-1 text-sm" aria-live="polite">
            {picked.size} section{picked.size === 1 ? "" : "s"} selected
          </p>
          <Button variant="ghost" size="sm" onClick={() => setPicked(new Set())} disabled={pending}>
            Clear
          </Button>
          <Button
            size="sm"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await training.add([...picked]);
                if (result.ok) {
                  toast.success(result.message ?? "Added.");
                  setPicked(new Set());
                } else toast.error(result.message ?? "That didn't work.");
              })
            }
          >
            {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <PlusIcon aria-hidden />}
            Add to training set
          </Button>
        </div>
      )}
    </div>
  );
}
