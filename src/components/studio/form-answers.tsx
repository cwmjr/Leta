"use client";

import { useId, useState, useTransition } from "react";
import { Loader2Icon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormFiller, type FillValues } from "@/components/form-filler/form-filler";
import { newBlockId, type BlockOf, type FormFieldKey } from "@/lib/learn/blocks";
import { locateQuote, newFieldKey } from "@/lib/learn/generate";
import type { LessonForm } from "@/lib/learn/types";
import { GRADING_METHOD_LABELS, type FormField } from "@/lib/library/types";
import { useEditor } from "./editor-context";

/** Chooses one of the agency's forms, and offers its newest version. */
export function FormChooser({ block, onChoose, without = [] }: { block: { formId: string; formVersionId: string }; onChoose: (form: LessonForm) => void; /** Forms that are already used. */ without?: string[] }) {
  const { options, loadForm } = useEditor();
  const [pending, startTransition] = useTransition();
  const id = useId();
  const current = options.forms.find((f) => f.id === block.formId);
  const choose = (formId: string) =>
    startTransition(async () => {
      const form = await loadForm(formId);
      if (form) onChoose(form);
      else toast.error("That form couldn't be loaded. Is it still published?");
    });
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Form</Label>
      <div className="flex items-center gap-2">
        <div className="w-full max-w-sm">
          <NativeSelect id={id} value={block.formId} disabled={pending} onChange={(e) => e.target.value && choose(e.target.value)}>
            <option value="">Choose a published form</option>
            {block.formId && !current && <option value={block.formId}>A form that&apos;s no longer available</option>}
            {options.forms.filter((f) => f.id === block.formId || !without.includes(f.id)).map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </NativeSelect>
        </div>
        {pending && <Loader2Icon className="size-4 animate-spin" aria-label="Loading the form" />}
      </div>
      {options.forms.length === 0 && <p className="text-xs text-muted-foreground">Publish a form in your agency&apos;s library first.</p>}
      {current && block.formVersionId && current.versionId !== block.formVersionId && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-amber-800 dark:text-amber-200">
          A newer version of this form has been published.
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => choose(current.id)}>
            Use the new version
          </Button>
        </p>
      )}
    </div>
  );
}

const shownValue = (field: FormField, value: string) => (field.field_type === "checkbox" ? (value === "true" ? "Ticked" : "Left empty") : value ? (field.options.find((o) => o.value === value)?.label ?? value) : "Left empty");

/** Keeps a list of per-cell items in the form's own order as cells are added. */
function insertInOrder<T extends { fieldKey: string }>(items: T[], item: T, fields: FormField[]): T[] {
  const order = new Map(fields.map((f, i) => [f.key, i]));
  const at = order.get(item.fieldKey) ?? fields.length;
  const before = items.findIndex((x) => (order.get(x.fieldKey) ?? fields.length) > at);
  return before < 0 ? [...items, item] : [...items.slice(0, before), item, ...items.slice(before)];
}

/** "Add a cell": for explaining or checking a cell that stays empty. */
function AddCell({ fields, used, onAdd, label }: { fields: FormField[]; used: Set<string>; onAdd: (field: FormField) => void; label: string }) {
  const id = useId();
  const left = fields.filter((f) => !used.has(f.key));
  if (!left.length) return null;
  return (
    <div className="flex max-w-sm flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect
        id={id}
        value=""
        onChange={(e) => {
          const field = left.find((f) => f.key === e.target.value);
          if (field) onAdd(field);
        }}
      >
        <option value="">Choose a cell</option>
        {left.map((f) => (
          <option key={f.key} value={f.key}>
            {f.label}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

const asText = (value: string | boolean) => (typeof value === "boolean" ? (value ? "true" : "") : value);

export function WalkthroughSteps({ block, onChange }: { block: BlockOf<"form_walkthrough">; onChange: (block: BlockOf<"form_walkthrough">) => void }) {
  const { forms } = useEditor();
  const [active, setActive] = useState<string | null>(null);
  const form = forms[block.formVersionId];
  if (!form) return null;
  const fieldOf = new Map(form.fields.map((f) => [f.key, f]));
  const values: FillValues = {};
  for (const s of block.steps) values[s.fieldKey] = fieldOf.get(s.fieldKey)?.field_type === "checkbox" ? s.value === "true" : s.value;
  const setSteps = (steps: typeof block.steps) => onChange({ ...block, steps });

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Fill in the form the way it should be done. Each cell you fill becomes a step, and you say why below.</p>
      <FormFiller
        pages={form.pages}
        fields={form.fields}
        values={values}
        activeKey={active}
        onChange={(key, raw) => {
          const value = asText(raw);
          const field = fieldOf.get(key);
          const step = block.steps.find((s) => s.fieldKey === key);
          setActive(key);
          if (step) setSteps(value || step.why ? block.steps.map((s) => (s === step ? { ...s, value } : s)) : block.steps.filter((s) => s !== step));
          else if (value && field) setSteps(insertInOrder(block.steps, { id: newBlockId(), fieldKey: key, value, why: "" }, form.fields));
        }}
      />
      {block.steps.length > 0 && (
        <ol className="divide-y rounded-lg border">
          {block.steps.map((s, i) => {
            const field = fieldOf.get(s.fieldKey);
            return (
              <li key={s.id} className={`flex gap-3 p-3 ${active === s.fieldKey ? "bg-amber-50 dark:bg-amber-950" : ""}`}>
                <span className="pt-0.5 text-sm text-muted-foreground tabular-nums">{i + 1}.</span>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="text-sm">
                    <span className="font-medium">{field?.label ?? "A cell this version of the form doesn't have"}</span>
                    <span className="text-muted-foreground">: {field ? shownValue(field, s.value) : s.value}</span>
                  </p>
                  <Textarea
                    aria-label={`Why ${field?.label ?? "this cell"} is filled in this way`}
                    value={s.why}
                    rows={1}
                    maxLength={2000}
                    placeholder="What goes here, and why"
                    onFocus={() => setActive(s.fieldKey)}
                    onChange={(e) => setSteps(block.steps.map((x) => (x === s ? { ...x, why: e.target.value } : x)))}
                  />
                </div>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove the step for ${field?.label ?? "this cell"}`} onClick={() => setSteps(block.steps.filter((x) => x !== s))}>
                  <Trash2Icon aria-hidden />
                </Button>
              </li>
            );
          })}
        </ol>
      )}
      <AddCell
        label="Explain a cell that stays empty"
        fields={form.fields}
        used={new Set(block.steps.map((s) => s.fieldKey))}
        onAdd={(field) => setSteps(insertInOrder(block.steps, { id: newBlockId(), fieldKey: field.key, value: "", why: "" }, form.fields))}
      />
    </div>
  );
}

/** Cells whose answer is typed; the others are easier to set on the form itself. */
const isTyped = (f: FormField) => f.field_type === "text" || f.field_type === "multiline" || f.field_type === "number";
const hasLeeway = (f: FormField) => f.grading_method === "numeric_tolerance" || f.grading_method === "date_time_tolerance";
const leewayUnit = (f: FormField) => (f.grading_method === "numeric_tolerance" ? "May be off by" : f.field_type === "date" ? "May be off by (days)" : "May be off by (minutes)");

/** The words of the facts an answer comes from, checked against them. */
function QuoteField({ id, label, value, facts, onChange }: { id: string; label: string; value: string; facts: string[]; onChange: (quote: string) => void }) {
  const found = value.trim() !== "" && facts.some((t) => locateQuote(t, value));
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>Where the facts say it</Label>
      <Input id={id} value={value} maxLength={2000} placeholder="Words copied from the facts" aria-label={`Where the facts give ${label}`} onChange={(e) => onChange(e.target.value)} />
      {!found && <p className="text-xs text-amber-800 dark:text-amber-200">{value.trim() ? "These words aren't in the facts." : "Check that the facts really settle this."}</p>}
    </div>
  );
}

type AnswersProps = {
  formVersionId: string;
  answers: FormFieldKey[];
  onChange: (answers: FormFieldKey[]) => void;
  /** The scenario's words. With them, every answer also says where it comes from. */
  facts?: string[];
};

/** A form's right answers, filled in on the form itself. */
export function PracticeAnswers({ formVersionId, answers, onChange, facts }: AnswersProps) {
  const { forms } = useEditor();
  const [active, setActive] = useState<string | null>(null);
  const id = useId();
  const form = forms[formVersionId];
  if (!form) return null;
  const fieldOf = new Map(form.fields.map((f) => [f.key, f]));
  const values: FillValues = {};
  for (const k of answers) values[k.fieldKey] = fieldOf.get(k.fieldKey)?.field_type === "checkbox" ? !k.blank && k.expected.includes("true") : (k.expected[0] ?? "");
  const setFields = onChange;
  const patch = (key: FormFieldKey, change: Partial<FormFieldKey>) => setFields(answers.map((k) => (k === key ? { ...k, ...change } : k)));

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Fill in the form with the right answers. Only the cells you give an answer for are checked. Trainees never see this copy.</p>
      <FormFiller
        pages={form.pages}
        fields={form.fields}
        values={values}
        activeKey={active}
        onChange={(fieldKey, raw) => {
          const value = asText(raw);
          const field = fieldOf.get(fieldKey);
          const key = answers.find((k) => k.fieldKey === fieldKey);
          setActive(fieldKey);
          if (!field || field.grading_method === "not_graded") return;
          const others = key?.expected.slice(1) ?? [];
          const expected = value ? [value, ...others.filter((o) => o !== value)] : others;
          if (key) {
            if (!expected.length && !key.explanation && field.field_type !== "checkbox") setFields(answers.filter((k) => k !== key));
            else patch(key, { expected, blank: expected.length === 0 });
          } else if (value) setFields(insertInOrder(answers, newFieldKey(field, [value]), form.fields));
        }}
      />
      {answers.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {answers.map((k) => {
            const field = fieldOf.get(k.fieldKey);
            const name = `${id}-${k.fieldKey}`;
            return (
              <li key={k.fieldKey} className={`space-y-2 p-3 ${active === k.fieldKey ? "bg-amber-50 dark:bg-amber-950" : ""}`} onFocus={() => setActive(k.fieldKey)}>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="min-w-40 flex-1 text-sm font-medium">{field?.label ?? "A cell this version of the form doesn't have"}</p>
                  {field && <span className="text-xs text-muted-foreground">{GRADING_METHOD_LABELS[field.grading_method]}</span>}
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Don't check ${field?.label ?? "this cell"}`} onClick={() => setFields(answers.filter((x) => x !== k))}>
                    <Trash2Icon aria-hidden />
                  </Button>
                </div>
                {field && (
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-1.5">
                      {isTyped(field) && !k.blank ? (
                        <>
                          <Label htmlFor={`${name}-a`}>{field.grading_method === "keywords" ? "Words that must appear, one per line" : "Right answers, one per line"}</Label>
                          <Textarea
                            id={`${name}-a`}
                            rows={1}
                            value={k.expected.join("\n")}
                            onChange={(e) => patch(k, { expected: e.target.value ? e.target.value.split("\n").slice(0, 20) : [] })}
                            placeholder={field.grading_method === "keywords" ? "red|maroon" : undefined}
                          />
                          {field.grading_method === "keywords" && <p className="text-xs text-muted-foreground">Put | between words that count the same.</p>}
                        </>
                      ) : (
                        <p className="text-sm">
                          <span className="text-muted-foreground">Right answer: </span>
                          {k.blank ? "Left empty" : k.expected.map((e) => shownValue(field, e)).join(" or ") || "Not set yet"}
                        </p>
                      )}
                      {field.field_type !== "checkbox" && (
                        <label className="flex items-center gap-2 text-xs">
                          <input type="checkbox" className="size-3.5 accent-primary" checked={k.blank} onChange={(e) => patch(k, { blank: e.target.checked, expected: e.target.checked ? [] : k.expected })} />
                          Should be left empty
                        </label>
                      )}
                      {hasLeeway(field) && !k.blank && (
                        <div className="flex items-center gap-2">
                          <Label htmlFor={`${name}-t`} className="text-xs font-normal">
                            {leewayUnit(field)}
                          </Label>
                          <Input
                            id={`${name}-t`}
                            type="number"
                            min={0}
                            step="any"
                            className="h-7 w-20"
                            value={k.tolerance ?? 0}
                            onChange={(e) => patch(k, { tolerance: Math.min(100_000, Math.max(0, Number(e.target.value) || 0)) })}
                          />
                        </div>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`${name}-e`}>What trainees see if they get it wrong</Label>
                      <Textarea id={`${name}-e`} rows={1} maxLength={2000} value={k.explanation} placeholder="The facts say she arrived at 22:15." onChange={(e) => patch(k, { explanation: e.target.value })} />
                      {facts && !k.blank && <QuoteField id={`${name}-q`} label={field.label} value={k.quote ?? ""} facts={facts} onChange={(quote) => patch(k, { quote })} />}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <AddCell
        label="Check a cell that should stay empty"
        fields={form.fields.filter((f) => f.grading_method !== "not_graded")}
        used={new Set(answers.map((k) => k.fieldKey))}
        onAdd={(field) => setFields(insertInOrder(answers, newFieldKey(field, []), form.fields))}
      />
    </div>
  );
}
