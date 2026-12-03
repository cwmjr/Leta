"use client";

import { useId } from "react";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { newBlockId } from "@/lib/learn/blocks";
import { AddButton, RemoveButton, replace } from "./bits";

type AnyQuestion = { id: string; prompt: string; kind: "single" | "multiple" | "order" | "short"; choices: { id: string; text: string }[] };
type AnyAnswer = { correct: string[]; explanation: string; model?: string };

/** Edits one question with its answer, for lessons and scenarios. Only scenarios have short written answers. */
export function QuestionForm<Q extends AnyQuestion, A extends AnyAnswer>({
  n,
  question: q,
  answer,
  allowShort = false,
  onChange,
  onRemove,
}: {
  n: number;
  question: Q;
  answer: A;
  allowShort?: boolean;
  onChange: (question: Q, answer: A) => void;
  onRemove: () => void;
}) {
  const id = useId();
  // Steps to put in order are edited in their right order, which is how the answer is stored.
  const choices = q.kind === "order" ? [...q.choices].sort((a, b) => answer.correct.indexOf(a.id) - answer.correct.indexOf(b.id)) : q.choices;
  const setChoices = (next: AnyQuestion["choices"], correct = answer.correct) => onChange({ ...q, choices: next }, { ...answer, correct: q.kind === "order" ? next.map((c) => c.id) : correct.filter((c) => next.some((x) => x.id === c)) });
  const move = (from: number, to: number) => {
    const next = [...choices];
    next.splice(to, 0, ...next.splice(from, 1));
    setChoices(next);
  };
  return (
    <fieldset className="space-y-3 rounded-lg border p-3">
      <legend className="sr-only">Question {n}</legend>
      <div className="flex items-start gap-2">
        <span className="pt-1.5 text-sm text-muted-foreground tabular-nums">{n}.</span>
        <Textarea aria-label={`Question ${n}`} rows={1} maxLength={2000} value={q.prompt} placeholder="What do you do first?" onChange={(e) => onChange({ ...q, prompt: e.target.value }, answer)} />
        <RemoveButton label={`Remove question ${n}`} onClick={onRemove} />
      </div>
      <div className="max-w-60 space-y-1.5">
        <Label htmlFor={`${id}-kind`}>Kind</Label>
        <NativeSelect
          id={`${id}-kind`}
          value={q.kind}
          onChange={(e) => {
            const kind = e.target.value as AnyQuestion["kind"];
            const correct = kind === "short" ? [] : kind === "order" ? choices.map((c) => c.id) : q.kind === "order" ? [] : kind === "single" ? answer.correct.slice(0, 1) : answer.correct;
            onChange({ ...q, kind }, { ...answer, correct });
          }}
        >
          <option value="single">One right answer</option>
          <option value="multiple">Several right answers</option>
          <option value="order">Put steps in order</option>
          {allowShort && <option value="short">Short written answer</option>}
        </NativeSelect>
      </div>
      {q.kind === "short" ? (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-model`}>What a good answer says</Label>
          <Textarea id={`${id}-model`} rows={2} maxLength={2000} value={answer.model ?? ""} onChange={(e) => onChange(q, { ...answer, model: e.target.value })} />
        </div>
      ) : (
        <div className="space-y-1.5">
          <p className="text-sm font-medium">{q.kind === "order" ? "Steps, in the right order" : "Choices. Tick what's right."}</p>
          {choices.map((c, i) => (
            <div key={c.id} className="flex items-center gap-2">
              {q.kind === "order" ? (
                <span className="w-5 text-right text-sm text-muted-foreground tabular-nums">{i + 1}.</span>
              ) : (
                <input
                  type={q.kind === "single" ? "radio" : "checkbox"}
                  name={`${id}-correct`}
                  aria-label={`Choice ${i + 1} is right`}
                  className="size-4 shrink-0 accent-primary"
                  checked={answer.correct.includes(c.id)}
                  onChange={(e) => onChange(q, { ...answer, correct: q.kind === "single" ? [c.id] : e.target.checked ? [...answer.correct, c.id] : answer.correct.filter((x) => x !== c.id) })}
                />
              )}
              <Input aria-label={q.kind === "order" ? `Step ${i + 1}` : `Choice ${i + 1}`} value={c.text} maxLength={600} onChange={(e) => setChoices(replace(choices, c, { text: e.target.value }))} />
              {q.kind === "order" && (
                <>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                    <ArrowUpIcon aria-hidden />
                  </Button>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move step ${i + 1} down`} disabled={i === choices.length - 1} onClick={() => move(i, i + 1)}>
                    <ArrowDownIcon aria-hidden />
                  </Button>
                </>
              )}
              <RemoveButton label={q.kind === "order" ? `Remove step ${i + 1}` : `Remove choice ${i + 1}`} onClick={() => setChoices(choices.filter((x) => x !== c))} />
            </div>
          ))}
          <AddButton disabled={choices.length >= 10} onClick={() => setChoices([...choices, { id: newBlockId(), text: "" }])}>
            {q.kind === "order" ? "Add step" : "Add choice"}
          </AddButton>
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-why`}>Explanation, shown after they answer</Label>
        <Textarea id={`${id}-why`} rows={1} maxLength={2000} value={answer.explanation} onChange={(e) => onChange(q, { ...answer, explanation: e.target.value })} />
      </div>
    </fieldset>
  );
}
