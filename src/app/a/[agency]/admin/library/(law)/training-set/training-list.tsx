"use client";

import { useConfirm } from "@/components/ui/confirm";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { Loader2Icon, SparklesIcon, TagsIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { ReviewBadge, TreatmentBadge } from "@/components/law/badges";
import { aboutCost } from "@/lib/ai/models";
import { MAX_ELEMENTS_BATCH, estimateElementsCost } from "@/lib/law/analysis";
import type { CaseTreatment, ReviewStatus } from "@/lib/law/types";
import { listTitles } from "@/lib/learn/check";
import type { ActionState } from "@/lib/types";

export type TrainingItem = {
  /** The section's or case's id. */
  id: string;
  href: string;
  title: string;
  subtitle: string;
  categoryIds: string[];
  status: ReviewStatus;
  /** Published lessons and scenarios that rely on it. */
  usedIn: string[];
  /** Statutes only. */
  textChanged?: boolean;
  removed?: boolean;
  /** Cases only. */
  treatment?: CaseTreatment;
};

type Category = { id: string; name: string };

function CategoriesDialog({ items, categories, save, disabled }: { items: TrainingItem[]; categories: Category[]; save: (categoryIds: string[]) => Promise<ActionState>; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Start from the categories every selected item already has.
        if (next) setChosen(categories.map((c) => c.id).filter((id) => items.every((i) => i.categoryIds.includes(id))));
        setOpen(next);
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" disabled={disabled} />}>
        <TagsIcon aria-hidden />
        Categories
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Categories for {items.length} {items.length === 1 ? "item" : "items"}
          </DialogTitle>
          <DialogDescription>{items.length > 1 ? "This replaces the categories each of them has now." : "Choose every category it belongs to."}</DialogDescription>
        </DialogHeader>
        {categories.length === 0 ? (
          <p className="text-sm text-muted-foreground">Create categories on the Categories &amp; events page first.</p>
        ) : (
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {categories.map((c) => (
              <li key={c.id}>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={chosen.includes(c.id)}
                    onChange={(e) => setChosen((v) => (e.target.checked ? [...v, c.id] : v.filter((x) => x !== c.id)))}
                  />
                  {c.name}
                </label>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button
            disabled={pending || categories.length === 0}
            onClick={() =>
              startTransition(async () => {
                const result = await save(chosen);
                if (result.ok) {
                  toast.success(result.message ?? "Saved.");
                  setOpen(false);
                } else toast.error(result.message ?? "That didn't work.");
              })
            }
          >
            {pending && <Loader2Icon className="animate-spin" aria-hidden />}
            Save categories
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Props = {
  kind: "statute" | "case";
  items: TrainingItem[];
  categories: Category[];
  setCategories: (itemIds: string[], categoryIds: string[]) => Promise<ActionState>;
  remove: (ids: string[]) => Promise<ActionState>;
  /** Drafts elements with AI; not offered for cases or when AI is off. */
  draft?: (ids: string[]) => Promise<ActionState>;
};

/** The agency's training statutes or cases, with actions on the ones that are ticked. */
export function TrainingList({ kind, items, categories, setCategories, remove, draft }: Props) {
  const confirmIt = useConfirm();
  const [filter, setFilter] = useState("all");
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [pending, startTransition] = useTransition();
  const [doing, setDoing] = useState<"draft" | "remove" | null>(null);

  const names = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const visible = items.filter((i) => {
    if (filter === "all") return true;
    if (filter === "none") return i.categoryIds.length === 0;
    if (filter === "review") return i.status !== "verified" || i.textChanged || i.removed;
    return i.categoryIds.includes(filter);
  });
  // Only what's on screen counts, so a filter never hides something about to be changed.
  const selected = visible.filter((i) => ticked.has(i.id));
  const toDraft = selected.filter((i) => i.status !== "verified");
  const all = visible.length > 0 && selected.length === visible.length;
  const what = kind === "statute" ? "Elements" : "Brief";

  const run = (which: "draft" | "remove", action: () => Promise<ActionState>) => {
    setDoing(which);
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        toast.success(result.message ?? "Done.");
        setTicked(new Set());
      } else toast.error(result.message ?? "That didn't work.");
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" className="size-4 accent-primary" checked={all} onChange={(e) => setTicked(new Set(e.target.checked ? visible.map((i) => i.id) : []))} />
          Select all
        </label>
        <div className="w-56">
          <Label htmlFor={`filter-${kind}`} className="sr-only">
            Show
          </Label>
          <NativeSelect id={`filter-${kind}`} value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">All ({items.length})</option>
            <option value="review">Needs review</option>
            <option value="none">No category</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        {selected.length > 0 && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground" aria-live="polite">
              {selected.length} selected
            </span>
            <CategoriesDialog items={selected} categories={categories} disabled={pending} save={(categoryIds) => setCategories(selected.map((i) => i.id), categoryIds)} />
            {draft && toDraft.length > 0 && (
              <Button variant="outline" size="sm" disabled={pending || toDraft.length > MAX_ELEMENTS_BATCH} onClick={() => run("draft", () => draft(toDraft.map((i) => i.id)))}>
                {pending && doing === "draft" ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
                {pending && doing === "draft"
                  ? "Reading…"
                  : toDraft.length > MAX_ELEMENTS_BATCH
                    ? `Draft elements (up to ${MAX_ELEMENTS_BATCH} at a time)`
                    : `Draft elements for ${toDraft.length}${aboutCost(estimateElementsCost(toDraft.map(() => 3_000)))}`}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={async () => {
                const verified = kind === "statute" ? selected.filter((i) => i.status === "verified").length : 0;
                const lost = verified ? ` The elements you verified for ${verified === selected.length ? "them" : `${verified} of them`} will be deleted.` : "";
                const content = [...new Set(selected.flatMap((i) => i.usedIn))];
                const used = content.length
                  ? `\n\nPublished lessons or scenarios rely on ${selected.length === 1 ? "it" : "some of them"}: ${listTitles(content)}. They'll stay up and be marked as outside your training set${verified ? ", without the elements you verified" : ""}. Review them afterwards.`
                  : "";
                if (await confirmIt({ title: `Remove ${selected.length} ${kind === "statute" ? "statute" : "case"}${selected.length === 1 ? "" : "s"} from your training set?`, body: `${lost}${used}`.trim() || undefined, confirm: "Remove", destructive: true })) {
                  run("remove", () => remove(selected.map((i) => i.id)));
                }
              }}
            >
              {pending && doing === "remove" ? <Loader2Icon className="animate-spin" aria-hidden /> : <Trash2Icon aria-hidden />}
              Remove
            </Button>
          </div>
        )}
      </div>
      {visible.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-6 text-sm text-muted-foreground">Nothing matches that filter.</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {visible.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-primary"
                checked={ticked.has(i.id)}
                aria-label={`Select ${i.title}`}
                onChange={(e) =>
                  setTicked((t) => {
                    const next = new Set(t);
                    if (e.target.checked) next.add(i.id);
                    else next.delete(i.id);
                    return next;
                  })
                }
              />
              <div className="min-w-48 flex-1">
                <Link href={i.href} className="text-sm font-medium hover:underline">
                  {i.title}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {[i.subtitle, i.categoryIds.map((id) => names.get(id)).filter(Boolean).join(", ") || "No category", i.usedIn.length > 0 && `used in ${i.usedIn.length} published ${i.usedIn.length === 1 ? "lesson or scenario" : "lessons and scenarios"}`]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              {i.removed && <Badge variant="destructive">No longer in the code</Badge>}
              {i.textChanged && <Badge variant="destructive">Text changed</Badge>}
              <ReviewBadge status={i.status} what={what} />
              {i.treatment && <TreatmentBadge treatment={i.treatment} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
