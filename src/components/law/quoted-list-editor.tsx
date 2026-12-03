"use client";

import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export type QuotedItem = { key: string; title?: string; text: string; quote: string };

export const newQuotedItem = (item: Partial<QuotedItem> = {}): QuotedItem => ({ key: crypto.randomUUID(), text: "", quote: "", ...item });

type Props = {
  legend: string;
  hint: string;
  /** What one item is called, e.g. "element". */
  noun: string;
  items: QuotedItem[];
  onChange: (items: QuotedItem[]) => void;
  /** Adds a short name above the text, e.g. the degree of an offense. */
  titleLabel?: string;
  textLabel: string;
  /** Whether this quote is in the source text; undefined when not checked yet (edited since saving). */
  quoteFound: (quote: string) => boolean;
  disabled: boolean;
};

/** Edits a list where each item cites the words of the law it comes from. */
export function QuotedListEditor({ legend, hint, noun, items, onChange, titleLabel, textLabel, quoteFound, disabled }: Props) {
  const update = (key: string, patch: Partial<QuotedItem>) => onChange(items.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  const move = (from: number, to: number) => {
    const next = [...items];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  };
  return (
    <fieldset className="space-y-3" disabled={disabled}>
      <legend className="text-sm font-medium">{legend}</legend>
      <p className="text-xs text-muted-foreground">{hint}</p>
      <ol className="space-y-2">
        {items.map((item, i) => (
          <li key={item.key} className="flex gap-2 rounded-lg border p-3">
            <span className="pt-1.5 text-xs text-muted-foreground tabular-nums">{i + 1}</span>
            <div className="min-w-0 flex-1 space-y-2">
              {titleLabel && (
                <Input value={item.title ?? ""} onChange={(e) => update(item.key, { title: e.target.value })} placeholder={titleLabel} aria-label={`${titleLabel}, ${noun} ${i + 1}`} maxLength={160} />
              )}
              <Textarea value={item.text} onChange={(e) => update(item.key, { text: e.target.value })} placeholder={textLabel} aria-label={`${textLabel}, ${noun} ${i + 1}`} maxLength={600} rows={1} className="min-h-8" />
              <div>
                <Input
                  value={item.quote}
                  onChange={(e) => update(item.key, { quote: e.target.value })}
                  placeholder="Words from the text"
                  aria-label={`Words from the text, ${noun} ${i + 1}`}
                  aria-invalid={item.quote.trim() !== "" && !quoteFound(item.quote)}
                  maxLength={600}
                  className="text-xs md:text-xs"
                />
                {item.quote.trim() !== "" && !quoteFound(item.quote) && <p className="mt-1 text-xs text-destructive">These words aren&apos;t in the text. Copy them exactly, or clear this.</p>}
              </div>
            </div>
            <div className="flex flex-col">
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${noun} ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                <ArrowUpIcon aria-hidden />
              </Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${noun} ${i + 1} down`} disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>
                <ArrowDownIcon aria-hidden />
              </Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${noun} ${i + 1}`} onClick={() => onChange(items.filter((x) => x.key !== item.key))}>
                <Trash2Icon aria-hidden />
              </Button>
            </div>
          </li>
        ))}
      </ol>
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...items, newQuotedItem()])}>
        <PlusIcon aria-hidden />
        Add {noun}
      </Button>
    </fieldset>
  );
}
