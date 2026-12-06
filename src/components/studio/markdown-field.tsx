"use client";

import { useId, useRef, useState, useTransition } from "react";
import { Loader2Icon, QuoteIcon, SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { RichText } from "@/components/content/rich-text";
import type { TutorSource } from "@/lib/tutor/refs";
import { useEditor } from "./editor-context";

/** Finds a passage in the agency's library and hands back its ref. */
function CiteDialog({ onPick }: { onPick: (source: TutorSource) => void }) {
  const { findSources } = useEditor();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [where, setWhere] = useState<"law" | "policy">("law");
  const [found, setFound] = useState<{ sources: TutorSource[]; message?: string }>({ sources: [] });
  const [pending, startTransition] = useTransition();
  const id = useId();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="ghost" size="sm" />}>
        <QuoteIcon aria-hidden />
        Cite
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Cite a Source</DialogTitle>
          <DialogDescription>Search your training set or your documents. The citation goes in where your cursor was.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            // Dialogs render elsewhere, but React still passes the event up to the form around this field.
            e.stopPropagation();
            startTransition(async () => setFound(await findSources(query, where)));
          }}
        >
          <div className="min-w-48 flex-1 space-y-1.5">
            <Label htmlFor={`${id}-q`}>Look for</Label>
            <Input id={`${id}-q`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="inventory before tow, or a section number" />
          </div>
          <div className="w-44 space-y-1.5">
            <Label htmlFor={`${id}-w`}>In</Label>
            <NativeSelect id={`${id}-w`} value={where} onChange={(e) => setWhere(e.target.value as "law" | "policy")}>
              <option value="law">Statutes and cases</option>
              <option value="policy">Agency documents</option>
            </NativeSelect>
          </div>
          <Button type="submit" disabled={pending || query.trim().length < 2}>
            {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <SearchIcon aria-hidden />}
            Search
          </Button>
        </form>
        <div aria-live="polite" className="space-y-2">
          {found.message && <p className="text-sm text-muted-foreground">{found.message}</p>}
          <ul className="space-y-2">
            {found.sources.map((s) => (
              <li key={s.ref} className="flex items-start gap-3 rounded-lg border p-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm font-medium">
                    {s.label} {s.title && <span className="font-normal text-muted-foreground">{s.title}</span>}
                  </p>
                  {s.warnings.map((w) => (
                    <p key={w} className="text-xs text-destructive">
                      {w}
                    </p>
                  ))}
                  <p className="line-clamp-3 text-xs text-muted-foreground">{s.text}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onPick(s);
                    setOpen(false);
                  }}
                >
                  Cite
                </Button>
              </li>
            ))}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  rows?: number;
  /** Plain text, shown just as it's typed: facts, reports and model answers. */
  plain?: boolean;
};

/** A Markdown box with citations and a preview, or a plain one. */
export function MarkdownField({ label, value, onChange, hint, rows = 4, plain = false }: Props) {
  const { sources, addSources } = useEditor();
  const [preview, setPreview] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor={id} className="flex-1">
          {label}
        </Label>
        {!plain && !preview && (
          <CiteDialog
            onPick={(source) => {
              addSources([source]);
              const at = box.current?.selectionEnd ?? value.length;
              const before = value.slice(0, at).trimEnd();
              onChange(`${before}${before ? " " : ""}[[${source.ref}]]${value.slice(at)}`);
            }}
          />
        )}
        {!plain && (
          <Button type="button" variant="ghost" size="sm" aria-pressed={preview} disabled={!value.trim() && !preview} onClick={() => setPreview(!preview)}>
            {preview ? "Edit" : "Preview"}
          </Button>
        )}
      </div>
      {preview ? (
        <div className="rounded-lg border p-3">
          <RichText text={value} sources={sources} anchorFor={(ref) => `${id}-${ref.replace(":", "-")}`} />
        </div>
      ) : (
        <Textarea ref={box} id={id} value={value} rows={rows} maxLength={20_000} onChange={(e) => onChange(e.target.value)} className="max-h-[60dvh]" />
      )}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
