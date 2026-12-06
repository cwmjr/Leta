"use client";

import { useState, useTransition } from "react";
import { Loader2Icon, PencilIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage } from "@/components/forms/form-message";
import type { ActionState } from "@/lib/types";
import type { RuleInput } from "./actions";

export type Option = { id: string; label: string };
export type RuleOptions = {
  categories: Option[];
  events: Option[];
  forms: Option[];
  procedures: Option[];
  documents: Option[];
};

function Checklist({
  legend,
  options,
  value,
  onChange,
  empty,
}: {
  legend: string;
  options: Option[];
  value: string[];
  onChange: (v: string[]) => void;
  empty: string;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">{legend}</legend>
      {options.length === 0 ? (
        <p className="text-xs text-muted-foreground">{empty}</p>
      ) : (
        <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
          {options.map((o) => {
            const on = value.includes(o.id);
            return (
              <label
                key={o.id}
                className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${on ? "border-primary bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-muted"}`}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={on}
                  onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((v) => v !== o.id))}
                />
                {o.label}
              </label>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

export function RuleDialog({
  save,
  options,
  initial,
}: {
  save: (input: RuleInput) => Promise<ActionState>;
  options: RuleOptions;
  initial?: RuleInput & { name: string };
}) {
  const blank: RuleInput = {
    name: "",
    description: "",
    sourceDocumentId: null,
    sourceQuote: "",
    active: true,
    categoryIds: [],
    eventTagIds: [],
    formIds: [],
    procedureIds: [],
  };
  const [open, setOpen] = useState(false);
  const [rule, setRule] = useState<RuleInput>(initial ?? blank);
  const [state, setState] = useState<ActionState>({ ok: false });
  const [pending, startTransition] = useTransition();
  const set = <K extends keyof RuleInput>(k: K, v: RuleInput[K]) => setRule((r) => ({ ...r, [k]: v }));

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setRule(initial ?? blank);
          setState({ ok: false });
        }
      }}
    >
      {initial ? (
        <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Edit ${initial.name}`} />}>
          <PencilIcon aria-hidden />
        </DialogTrigger>
      ) : (
        <DialogTrigger className={buttonVariants()}>
          <PlusIcon aria-hidden />
          Add rule
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{initial ? "Edit Policy Rule" : "Add a Policy Rule"}</DialogTitle>
          <DialogDescription>
            The rule applies when a scenario is in one of the chosen categories (or any category, if you pick none)
            and involves every chosen event.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            startTransition(async () => {
              const result = await save(rule);
              if (result.ok) {
                toast.success(result.message ?? "Saved.");
                setOpen(false);
              } else setState(result);
            });
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="rule-name">Name</Label>
            <Input
              id="rule-name"
              value={rule.name}
              onChange={(e) => set("name", e.target.value)}
              placeholder="DV arrest requires the lethality assessment"
              required
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Checklist
              legend="When the category is…"
              options={options.categories}
              value={rule.categoryIds}
              onChange={(v) => set("categoryIds", v)}
              empty="No categories yet. Add them under Categories & events."
            />
            <Checklist
              legend="…and these events happen"
              options={options.events}
              value={rule.eventTagIds}
              onChange={(v) => set("eventTagIds", v)}
              empty="No events yet. Add them under Categories & events."
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Checklist
              legend="Then these forms are required"
              options={options.forms}
              value={rule.formIds}
              onChange={(v) => set("formIds", v)}
              empty="No forms yet."
            />
            <Checklist
              legend="And these procedures"
              options={options.procedures}
              value={rule.procedureIds}
              onChange={(v) => set("procedureIds", v)}
              empty="No procedures yet."
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_1fr]">
            <div className="space-y-2">
              <Label htmlFor="rule-doc">Policy it comes from</Label>
              <NativeSelect
                id="rule-doc"
                value={rule.sourceDocumentId ?? ""}
                onChange={(e) => set("sourceDocumentId", e.target.value || null)}
              >
                <option value="">Not linked</option>
                {options.documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <label className="flex items-center gap-2 self-end pb-1.5 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={rule.active} onChange={(e) => set("active", e.target.checked)} />
              Rule is on
            </label>
          </div>
          <div className="space-y-2">
            <Label htmlFor="rule-quote">Policy wording (optional)</Label>
            <Textarea
              id="rule-quote"
              rows={2}
              value={rule.sourceQuote}
              onChange={(e) => set("sourceQuote", e.target.value)}
              placeholder="Quote the sentence that requires it, so reviewers and the compliance audit can check it."
            />
          </div>
          <FormMessage state={state} />
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" aria-hidden />}
              {initial ? "Save rule" : "Add rule"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
