"use client";

import { useId, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { emptyBlock, newBlockId, youtubeIdFrom, type Block, type BlockKey, type BlockOf, type KeyOf } from "@/lib/learn/blocks";
import type { LessonForm } from "@/lib/learn/types";
import { useEditor } from "./editor-context";
import { FormChooser, PracticeAnswers, WalkthroughSteps } from "./form-answers";
import { MarkdownField } from "./markdown-field";

type Change = (block: Block, key?: BlockKey) => void;

/** A heading for the part of a block trainees don't see until they've handed something in. */
function AnswerSection({ children }: { children: React.ReactNode }) {
  return (
    <section aria-label="Answers" className="space-y-4 rounded-lg border border-dashed bg-muted/30 p-4">
      <p className="text-xs font-medium text-muted-foreground uppercase">Shown only after the trainee hands it in</p>
      {children}
    </section>
  );
}

function AddButton({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={onClick} disabled={disabled}>
      <PlusIcon aria-hidden />
      {children}
    </Button>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="icon-sm" aria-label={label} onClick={onClick}>
      <Trash2Icon aria-hidden />
    </Button>
  );
}

const replace = <T,>(items: T[], item: T, change: Partial<T>) => items.map((x) => (x === item ? { ...x, ...change } : x));

/** Words that have to match the text they're taken from. */
function QuoteInput({ label, value, text, onChange }: { label: string; value: string; text: string; onChange: (quote: string) => void }) {
  const missing = value.trim() !== "" && !text.includes(value);
  return (
    <div className="space-y-1">
      <Input aria-label={label} aria-invalid={missing} value={value} maxLength={2000} placeholder="Words copied exactly from the text" onChange={(e) => onChange(e.target.value)} />
      {missing && <p className="text-xs text-destructive">These words aren&apos;t in the text exactly like this.</p>}
    </div>
  );
}

function AuthorityForm({ block, onChange }: { block: BlockOf<"authority">; onChange: Change }) {
  const { options } = useEditor();
  const id = useId();
  const choices = block.kind === "law" ? options.statutes : options.cases;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-k`}>Show a</Label>
          <NativeSelect id={`${id}-k`} value={block.kind} onChange={(e) => onChange({ ...block, kind: e.target.value as "law" | "case", sourceId: "" })}>
            <option value="law">Statute</option>
            <option value="case">Case</option>
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-s`}>From your training set</Label>
          <NativeSelect id={`${id}-s`} value={block.sourceId} onChange={(e) => onChange({ ...block, sourceId: e.target.value })}>
            <option value="">Choose one</option>
            {block.sourceId && !choices.some((c) => c.id === block.sourceId) && <option value={block.sourceId}>One that&apos;s no longer in your library</option>}
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <MarkdownField label="What to look for in it (optional)" value={block.note} rows={2} onChange={(note) => onChange({ ...block, note })} />
      <p className="text-xs text-muted-foreground">Trainees see its current text with the elements you verified, so it never goes out of date.</p>
    </div>
  );
}

function WorkedExampleForm({ block, onChange }: { block: BlockOf<"worked_example">; onChange: Change }) {
  const set = (notes: typeof block.notes) => onChange({ ...block, notes });
  return (
    <div className="space-y-4">
      <MarkdownField label="The situation, and what to notice" value={block.intro} rows={2} onChange={(intro) => onChange({ ...block, intro })} />
      <MarkdownField label="The model report" value={block.text} rows={8} plain onChange={(text) => onChange({ ...block, text })} />
      <div className="space-y-2">
        <p className="text-sm font-medium">Notes</p>
        {block.notes.map((n, i) => (
          <div key={n.id} className="flex gap-2 rounded-lg border p-3">
            <div className="min-w-0 flex-1 space-y-1.5">
              <QuoteInput label={`Words note ${i + 1} is about`} value={n.quote} text={block.text} onChange={(quote) => set(replace(block.notes, n, { quote }))} />
              <Textarea aria-label={`Note ${i + 1}`} rows={1} maxLength={2000} value={n.note} placeholder="Why this works" onChange={(e) => set(replace(block.notes, n, { note: e.target.value }))} />
            </div>
            <RemoveButton label={`Remove note ${i + 1}`} onClick={() => set(block.notes.filter((x) => x !== n))} />
          </div>
        ))}
        <AddButton disabled={block.notes.length >= 40} onClick={() => set([...block.notes, { id: newBlockId(), quote: "", note: "" }])}>
          Add note
        </AddButton>
      </div>
    </div>
  );
}

function FixItForm({ block, answers, onChange }: { block: BlockOf<"fix_it">; answers: KeyOf<"fix_it">; onChange: Change }) {
  const set = (change: Partial<KeyOf<"fix_it">>) => onChange(block, { ...answers, ...change });
  return (
    <div className="space-y-4">
      <MarkdownField label="Instructions (optional)" value={block.instructions} rows={2} onChange={(instructions) => onChange({ ...block, instructions })} />
      <MarkdownField label="What actually happened" value={block.facts} plain hint="The trainee needs these to fix what's wrong or missing. Use made-up facts only." onChange={(facts) => onChange({ ...block, facts })} />
      <MarkdownField label="The report to fix" value={block.flawed} rows={8} plain onChange={(flawed) => onChange({ ...block, flawed })} />
      <AnswerSection>
        <div className="space-y-2">
          <p className="text-sm font-medium">Problems in the report</p>
          {answers.issues.map((x, i) => (
            <div key={x.id} className="flex gap-2 rounded-lg border bg-background p-3">
              <div className="min-w-0 flex-1 space-y-1.5">
                <Textarea aria-label={`Problem ${i + 1}`} rows={1} maxLength={2000} value={x.problem} placeholder="What's wrong" onChange={(e) => set({ issues: replace(answers.issues, x, { problem: e.target.value }) })} />
                <Textarea aria-label={`Fix for problem ${i + 1}`} rows={1} maxLength={2000} value={x.fix} placeholder="How to fix it" onChange={(e) => set({ issues: replace(answers.issues, x, { fix: e.target.value }) })} />
                <QuoteInput label={`Words problem ${i + 1} is in (leave empty if something is missing)`} value={x.quote} text={block.flawed} onChange={(quote) => set({ issues: replace(answers.issues, x, { quote }) })} />
              </div>
              <RemoveButton label={`Remove problem ${i + 1}`} onClick={() => set({ issues: answers.issues.filter((y) => y !== x) })} />
            </div>
          ))}
          <AddButton disabled={answers.issues.length >= 40} onClick={() => set({ issues: [...answers.issues, { id: newBlockId(), quote: "", problem: "", fix: "" }] })}>
            Add problem
          </AddButton>
        </div>
        <MarkdownField label="The corrected report" value={answers.corrected} rows={8} plain onChange={(corrected) => set({ corrected })} />
      </AnswerSection>
    </div>
  );
}

function PracticeForm({ block, answers, onChange }: { block: BlockOf<"practice">; answers: KeyOf<"practice">; onChange: Change }) {
  const set = (change: Partial<KeyOf<"practice">>) => onChange(block, { ...answers, ...change });
  return (
    <div className="space-y-4">
      <MarkdownField label="What to write" value={block.instructions} rows={3} onChange={(instructions) => onChange({ ...block, instructions })} />
      <MarkdownField label="Facts to write it from" value={block.facts} plain hint="Use made-up facts only." onChange={(facts) => onChange({ ...block, facts })} />
      <AnswerSection>
        <div className="space-y-2">
          <p className="text-sm font-medium">What a good answer does</p>
          <p className="text-xs text-muted-foreground">Feedback goes through these one by one, so make each something you can check from the writing alone.</p>
          {answers.criteria.map((c, i) => (
            <div key={c.id} className="flex items-start gap-2">
              <Textarea aria-label={`Point ${i + 1}`} rows={1} maxLength={2000} value={c.text} placeholder="Says why the vehicle couldn't stay where it was" onChange={(e) => set({ criteria: replace(answers.criteria, c, { text: e.target.value }) })} />
              <RemoveButton label={`Remove point ${i + 1}`} onClick={() => set({ criteria: answers.criteria.filter((x) => x !== c) })} />
            </div>
          ))}
          <AddButton disabled={answers.criteria.length >= 20} onClick={() => set({ criteria: [...answers.criteria, { id: newBlockId(), text: "" }] })}>
            Add point
          </AddButton>
        </div>
        <MarkdownField label="One good answer" value={answers.modelAnswer} rows={6} plain onChange={(modelAnswer) => set({ modelAnswer })} />
      </AnswerSection>
    </div>
  );
}

type Question = BlockOf<"knowledge_check">["questions"][number];

function QuestionForm({
  n,
  question: q,
  answer,
  onChange,
  onRemove,
}: {
  n: number;
  question: Question;
  answer: { correct: string[]; explanation: string };
  onChange: (question: Question, answer: { correct: string[]; explanation: string }) => void;
  onRemove: () => void;
}) {
  const id = useId();
  // Steps to put in order are edited in their right order, which is how the answer is stored.
  const choices = q.kind === "order" ? [...q.choices].sort((a, b) => answer.correct.indexOf(a.id) - answer.correct.indexOf(b.id)) : q.choices;
  const setChoices = (next: Question["choices"], correct = answer.correct) => onChange({ ...q, choices: next }, { ...answer, correct: q.kind === "order" ? next.map((c) => c.id) : correct.filter((c) => next.some((x) => x.id === c)) });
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
            const kind = e.target.value as Question["kind"];
            const correct = kind === "order" ? choices.map((c) => c.id) : q.kind === "order" ? [] : kind === "single" ? answer.correct.slice(0, 1) : answer.correct;
            onChange({ ...q, kind }, { ...answer, correct });
          }}
        >
          <option value="single">One right answer</option>
          <option value="multiple">Several right answers</option>
          <option value="order">Put steps in order</option>
        </NativeSelect>
      </div>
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
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-why`}>Explanation, shown after they answer</Label>
        <Textarea id={`${id}-why`} rows={1} maxLength={2000} value={answer.explanation} onChange={(e) => onChange(q, { ...answer, explanation: e.target.value })} />
      </div>
    </fieldset>
  );
}

function KnowledgeCheckForm({ block, answers, onChange }: { block: BlockOf<"knowledge_check">; answers: KeyOf<"knowledge_check">; onChange: Change }) {
  const blank = { correct: [], explanation: "" };
  return (
    <div className="space-y-3">
      {block.questions.map((q, i) => (
        <QuestionForm
          key={q.id}
          n={i + 1}
          question={q}
          answer={answers.answers[q.id] ?? blank}
          onChange={(next, answer) => onChange({ ...block, questions: block.questions.map((x) => (x.id === q.id ? next : x)) }, { ...answers, answers: { ...answers.answers, [q.id]: answer } })}
          onRemove={() =>
            onChange({ ...block, questions: block.questions.filter((x) => x.id !== q.id) }, { ...answers, answers: Object.fromEntries(Object.entries(answers.answers).filter(([k]) => k !== q.id)) })
          }
        />
      ))}
      <AddButton
        disabled={block.questions.length >= 20}
        onClick={() => {
          const q: Question = { id: newBlockId(), prompt: "", kind: "single", choices: [0, 1, 2].map(() => ({ id: newBlockId(), text: "" })) };
          onChange({ ...block, questions: [...block.questions, q] }, { ...answers, answers: { ...answers.answers, [q.id]: blank } });
        }}
      >
        Add question
      </AddButton>
    </div>
  );
}

function ProcedureForm({ block, onChange }: { block: BlockOf<"procedure">; onChange: Change }) {
  const { options } = useEditor();
  const id = useId();
  return (
    <div className="space-y-4">
      <div className="max-w-md space-y-1.5">
        <Label htmlFor={id}>Procedure</Label>
        <NativeSelect id={id} value={block.procedureId} onChange={(e) => onChange({ ...block, procedureId: e.target.value })}>
          <option value="">Choose one from your library</option>
          {block.procedureId && !options.procedures.some((p) => p.id === block.procedureId) && <option value={block.procedureId}>One that&apos;s no longer in your library</option>}
          {options.procedures.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <MarkdownField label="What to say about it (optional)" value={block.note} rows={2} onChange={(note) => onChange({ ...block, note })} />
    </div>
  );
}

const toSeconds = (s: string): number | null => {
  const parts = s.trim().split(":").map(Number);
  if (!s.trim() || parts.length > 3 || parts.some((p) => !Number.isInteger(p) || p < 0)) return null;
  return Math.min(86_400, parts.reduce((total, p) => total * 60 + p, 0));
};
const toClock = (s: number | null) => {
  if (s === null) return "";
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
};

function ClipForm({ block, onChange }: { block: BlockOf<"clip">; onChange: Change }) {
  const id = useId();
  const [link, setLink] = useState(block.youtubeId ? `https://youtu.be/${block.youtubeId}` : "");
  const [start, setStart] = useState(toClock(block.start));
  const [end, setEnd] = useState(toClock(block.end));
  const bad = link.trim() !== "" && !youtubeIdFrom(link);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_7rem_7rem]">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-l`}>YouTube link</Label>
          <Input
            id={`${id}-l`}
            value={link}
            aria-invalid={bad}
            placeholder="https://www.youtube.com/watch?v=…"
            onChange={(e) => {
              setLink(e.target.value);
              onChange({ ...block, youtubeId: youtubeIdFrom(e.target.value) ?? "" });
            }}
          />
          {bad && <p className="text-xs text-destructive">That isn&apos;t a link to a YouTube video.</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-s`}>Starts at</Label>
          <Input id={`${id}-s`} value={start} placeholder="1:05" onChange={(e) => (setStart(e.target.value), onChange({ ...block, start: toSeconds(e.target.value) }))} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-e`}>Ends at</Label>
          <Input id={`${id}-e`} value={end} placeholder="2:30" onChange={(e) => (setEnd(e.target.value), onChange({ ...block, end: toSeconds(e.target.value) }))} />
        </div>
      </div>
      <MarkdownField label="What to watch for" value={block.caption} rows={2} onChange={(caption) => onChange({ ...block, caption })} />
      <p className="text-xs text-muted-foreground">The video plays from YouTube. Nothing is downloaded or copied.</p>
    </div>
  );
}

/** The editing form for one block. Interactive blocks pass their answers back with every change. */
export function BlockForm({ block, answers, onChange }: { block: Block; answers: BlockKey | undefined; onChange: Change }) {
  // Switching to another form, or a newer version of it, keeps the answers whose cells still exist.
  const chooseForm = (b: BlockOf<"form_walkthrough"> | BlockOf<"form_practice">, form: LessonForm, own?: KeyOf<"form_practice">) => {
    const has = new Set(form.fields.map((f) => f.key));
    const ids = { formId: form.formId, formVersionId: form.versionId };
    if (b.type === "form_walkthrough") onChange({ ...b, ...ids, steps: b.steps.filter((s) => has.has(s.fieldKey)) });
    else onChange({ ...b, ...ids }, own && { ...own, fields: own.fields.filter((f) => has.has(f.fieldKey)) });
  };
  // Interactive blocks always have answers, but be safe with content from elsewhere.
  const key = <T extends BlockKey["type"]>(type: T) => (answers?.type === type ? answers : emptyBlock(type).key) as KeyOf<T>;
  switch (block.type) {
    case "text":
      return <MarkdownField label="Text" value={block.body} rows={6} hint="Markdown: **bold**, lists, ### headings, tables and ```mermaid diagrams." onChange={(body) => onChange({ ...block, body })} />;
    case "authority":
      return <AuthorityForm block={block} onChange={onChange} />;
    case "worked_example":
      return <WorkedExampleForm block={block} onChange={onChange} />;
    case "fix_it":
      return <FixItForm block={block} answers={key("fix_it")} onChange={(b, k) => onChange(b, k ?? key("fix_it"))} />;
    case "practice":
      return <PracticeForm block={block} answers={key("practice")} onChange={(b, k) => onChange(b, k ?? key("practice"))} />;
    case "knowledge_check":
      return <KnowledgeCheckForm block={block} answers={key("knowledge_check")} onChange={onChange} />;
    case "form_walkthrough":
      return (
        <div className="space-y-4">
          <FormChooser block={block} onChoose={(form) => chooseForm(block, form)} />
          <MarkdownField label="Example facts" value={block.facts} plain hint="Use made-up facts only." onChange={(facts) => onChange({ ...block, facts })} />
          <WalkthroughSteps block={block} onChange={onChange} />
        </div>
      );
    case "form_practice": {
      const current = key("form_practice");
      return (
        <div className="space-y-4">
          <FormChooser block={block} onChoose={(form) => chooseForm(block, form, current)} />
          <MarkdownField label="Instructions (optional)" value={block.instructions} rows={2} onChange={(instructions) => onChange({ ...block, instructions }, current)} />
          <MarkdownField label="Facts to fill it in from" value={block.facts} plain hint="Use made-up facts only." onChange={(facts) => onChange({ ...block, facts }, current)} />
          {block.formVersionId && (
            <AnswerSection>
              <PracticeAnswers block={block} answers={current} onChange={(k) => onChange(block, k)} />
            </AnswerSection>
          )}
        </div>
      );
    }
    case "procedure":
      return <ProcedureForm block={block} onChange={onChange} />;
    case "clip":
      return <ClipForm block={block} onChange={onChange} />;
  }
}
