"use client";

import { useConfirm } from "@/components/ui/confirm";
import { useId, useState, useTransition } from "react";
import { Loader2Icon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { AddButton, AnswerSection, RemoveButton, replace } from "@/components/studio/bits";
import { useEditor } from "@/components/studio/editor-context";
import { FormChooser, PracticeAnswers } from "@/components/studio/form-answers";
import { MarkdownField } from "@/components/studio/markdown-field";
import { QuestionForm } from "@/components/studio/question-form";
import { CriteriaEditor, MoveButtons, SectionsEditor } from "@/components/studio/report-shape";
import { formatUsd, aboutCost } from "@/lib/ai/models";
import { newBlockId } from "@/lib/learn/blocks";
import type { LessonForm } from "@/lib/learn/types";
import { keyOf, type FormAnswers, type Question, type ScenarioKeys, type Task, type TaskKey, type TaskKeyOf, type TaskOf } from "@/lib/scenarios/content";
import { FORM_ANSWERS_COST } from "@/lib/scenarios/generate";
import type { ReportType } from "@/lib/scenarios/types";
import type { FormAnswersState } from "../actions";

export type ScenarioOptions = {
  reportTypes: ReportType[];
  /** Names of each training statute's degrees. */
  degrees: Record<string, string[]>;
  procedures: Record<string, { title: string; steps: string[] }>;
  videos: { id: string; title: string; aiAllowed: boolean }[];
  /** What the policy rules call for, given the saved category and events. */
  required: { forms: { id: string; name: string; rule: string }[]; procedures: { id: string; name: string; rule: string }[] };
};

type Props<T extends Task["type"]> = {
  task: TaskOf<T>;
  answers: TaskKeyOf<T>;
  options: ScenarioOptions;
  onChange: (task: TaskOf<T>, answers?: TaskKeyOf<T>) => void;
};

const HIDDEN = "Answers. Trainees see them only with their results";

/** Moves one thing in a list. */
const moved = <T,>(items: T[], from: number, to: number): T[] => {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};

// ---------------------------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------------------------
function ReportTaskForm({ task, answers, options, onChange }: Props<"report">) {
  const confirmIt = useConfirm();
  const id = useId();
  return (
    <div className="space-y-4">
      {options.reportTypes.length > 0 && (
        <div className="max-w-sm space-y-1.5">
          <Label htmlFor={id}>Kind of report</Label>
          <NativeSelect
            id={id}
            value={task.reportTypeId}
            onChange={async (e) => {
              const type = options.reportTypes.find((t) => t.id === e.target.value);
              if (!type) return onChange({ ...task, reportTypeId: "" });
              if ((Object.values(answers.model).some(Boolean) || Object.values(answers.lookFor).some(Boolean)) && !(await confirmIt({ title: "Replace the sections and criteria?", body: "What's written for the ones that go is lost.", confirm: "Replace them" }))) return;
              onChange({ ...task, reportTypeId: type.id, sections: structuredClone(type.sections), criteria: structuredClone(type.criteria) });
            }}
          >
            <option value="">Only for this scenario</option>
            {options.reportTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionsEditor sections={task.sections} onChange={(sections) => onChange({ ...task, sections })} />
        <CriteriaEditor criteria={task.criteria} onChange={(criteria) => onChange({ ...task, criteria })} />
      </div>
      <AnswerSection label={HIDDEN}>
        {task.sections.map((s) => (
          <MarkdownField key={s.id} label={`One good report: ${s.title || "untitled section"}`} value={answers.model[s.id] ?? ""} rows={5} plain onChange={(text) => onChange(task, { ...answers, model: { ...answers.model, [s.id]: text } })} />
        ))}
        {task.criteria.map((c) => (
          <div key={c.id} className="space-y-1.5">
            <Label htmlFor={`${id}-${c.id}`}>
              Full points for &ldquo;{c.title || "untitled"}&rdquo; <span className="font-normal text-muted-foreground">({c.points})</span>
            </Label>
            <Textarea id={`${id}-${c.id}`} rows={1} maxLength={2000} value={answers.lookFor[c.id] ?? ""} placeholder="The facts and decisions this report has to include" onChange={(e) => onChange(task, { ...answers, lookFor: { ...answers.lookFor, [c.id]: e.target.value } })} />
          </div>
        ))}
      </AnswerSection>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------------------------
type DraftAnswers = (form: LessonForm, before: FormAnswers) => Promise<FormAnswersState>;

function FormsTaskForm({ task, answers, options, onChange, facts, draftAnswers, addNotes }: Props<"forms"> & { facts: string[]; draftAnswers?: DraftAnswers; addNotes: (notes: string[]) => void }) {
  const confirmIt = useConfirm();
  const { forms: loaded, loadForm } = useEditor();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const id = useId();
  const set = (forms: FormAnswers[]) => onChange(task, { ...answers, none: answers.none && forms.length === 0, forms });
  const patch = (form: FormAnswers, change: Partial<FormAnswers>) => set(replace(answers.forms, form, change));
  const missing = options.required.forms.filter((r) => !answers.forms.some((f) => f.formId === r.id));
  const add = (formId: string, why: string) =>
    startTransition(async () => {
      const form = await loadForm(formId);
      if (!form) return void toast.error("That form couldn't be loaded. Is it still published?");
      set([...answers.forms, { id: newBlockId(), formId: form.formId, formVersionId: form.versionId, why, fields: [] }]);
    });

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Depending on the assignment, trainees are shown these forms or have to work out which ones they need.</p>
      <AnswerSection label={HIDDEN}>
        {missing.length > 0 && (
          <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950">
            <p>Your policy rules call for {missing.length === 1 ? "a form that isn't" : "forms that aren't"} in the answers:</p>
            <ul className="space-y-1.5">
              {missing.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2">
                  <span className="flex-1">
                    <span className="font-medium">{r.name}</span> <span className="text-muted-foreground">({r.rule})</span>
                  </span>
                  <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => add(r.id, r.rule)}>
                    Add it
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {answers.forms.length === 0 && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={answers.none} onChange={(e) => onChange(task, { ...answers, none: e.target.checked })} />
            This call needs no form. Trainees who have to work that out are right to leave it empty.
          </label>
        )}
        {answers.forms.map((f, i) => {
          const form = loaded[f.formVersionId];
          return (
            <details key={f.id} open={answers.forms.length === 1 || !f.fields.length} className="rounded-lg border bg-background">
              <summary className="cursor-pointer px-3 py-2.5 text-sm">
                <span className="font-medium">{form?.name ?? `Form ${i + 1}`}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {f.fields.length} {f.fields.length === 1 ? "answer" : "answers"}
                </span>
              </summary>
              <div className="space-y-4 border-t p-3">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-60 flex-1">
                    <FormChooser
                      block={f}
                      without={answers.forms.map((x) => x.formId)}
                      onChoose={(next) => {
                        // A newer version keeps the answers whose cells still exist.
                        const has = new Set(next.fields.map((x) => x.key));
                        patch(f, { formId: next.formId, formVersionId: next.versionId, fields: f.fields.filter((x) => has.has(x.fieldKey)) });
                      }}
                    />
                  </div>
                  {draftAnswers && form && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pending}
                      title={`About ${formatUsd(FORM_ANSWERS_COST)}`}
                      onClick={async () => {
                        if (f.fields.length && !(await confirmIt({ title: "Replace this form's answers with new ones from the facts?", confirm: "Replace the answers" }))) return;
                        setBusy(f.id);
                        startTransition(async () => {
                          const result = await draftAnswers(form, f);
                          setBusy(null);
                          if (!result.ok || !result.answers) return void toast.error(result.message ?? "That didn't work.");
                          patch(f, result.answers);
                          if (result.notes?.length) addNotes(result.notes);
                          toast.success("Answers drafted. Check each one against the facts.");
                        });
                      }}
                    >
                      {busy === f.id ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
                      {busy === f.id ? "Drafting…" : `Draft the answers with AI${aboutCost(FORM_ANSWERS_COST)}`}
                    </Button>
                  )}
                  <RemoveButton label={`Remove ${form?.name ?? "this form"}`} onClick={() => set(answers.forms.filter((x) => x !== f))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${id}-${f.id}`}>Why it&apos;s needed here</Label>
                  <Input id={`${id}-${f.id}`} value={f.why} maxLength={2000} placeholder="Policy requires it whenever a vehicle is stored." onChange={(e) => patch(f, { why: e.target.value })} />
                </div>
                {f.formVersionId && <PracticeAnswers formVersionId={f.formVersionId} answers={f.fields} facts={facts} onChange={(fields) => patch(f, { fields })} />}
              </div>
            </details>
          );
        })}
        <AddButton disabled={answers.forms.length >= 10} onClick={() => set([...answers.forms, { id: newBlockId(), formId: "", formVersionId: "", why: "", fields: [] }])}>
          Add a form
        </AddButton>
      </AnswerSection>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Procedure
// ---------------------------------------------------------------------------------------------
function ProcedureTaskForm({ task, answers, options, onChange }: Props<"procedure">) {
  const confirmIt = useConfirm();
  const id = useId();
  const textOf = new Map(task.steps.map((s) => [s.id, s.text]));
  const right = answers.correct.filter((c) => textOf.has(c));
  const wrong = task.steps.filter((s) => !right.includes(s.id)).map((s) => s.id);
  const setText = (stepId: string, text: string) => onChange({ ...task, steps: task.steps.map((s) => (s.id === stepId ? { ...s, text } : s)) });
  const add = (belongs: boolean) => {
    const step = { id: newBlockId(), text: "" };
    onChange({ ...task, steps: [...task.steps, step] }, belongs ? { ...answers, correct: [...right, step.id] } : answers);
  };
  const remove = (stepId: string) => onChange({ ...task, steps: task.steps.filter((s) => s.id !== stepId) }, { ...answers, correct: right.filter((c) => c !== stepId) });
  const missing = options.required.procedures.filter((p) => p.id !== answers.procedureId);

  const row = (stepId: string, i: number, belongs: boolean) => (
    <li key={stepId} className="flex gap-2 rounded-lg border bg-background p-3">
      {belongs && <span className="pt-1.5 text-sm text-muted-foreground tabular-nums">{i + 1}.</span>}
      <div className="min-w-0 flex-1 space-y-1.5">
        <Input aria-label={belongs ? `Step ${i + 1}` : `Wrong step ${i + 1}`} value={textOf.get(stepId) ?? ""} maxLength={600} placeholder={belongs ? "Inventory the vehicle" : "Something a new officer might do by mistake"} onChange={(e) => setText(stepId, e.target.value)} />
        <Input aria-label={`Why: ${textOf.get(stepId) || `step ${i + 1}`}`} value={answers.why[stepId] ?? ""} maxLength={2000} placeholder={belongs ? "Why it comes here (optional)" : "Why it doesn't belong"} onChange={(e) => onChange(task, { ...answers, why: { ...answers.why, [stepId]: e.target.value } })} />
      </div>
      <div className="flex items-start">
        {belongs && <MoveButtons index={i} count={right.length} label={textOf.get(stepId) || `step ${i + 1}`} onMove={(to) => onChange(task, { ...answers, correct: moved(right, i, to) })} />}
        <RemoveButton label={`Remove ${textOf.get(stepId) || `step ${i + 1}`}`} onClick={() => remove(stepId)} />
      </div>
    </li>
  );

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Trainees get all the steps mixed up, right and wrong. They pick the ones that belong and put them in order.</p>
      <AnswerSection label={HIDDEN}>
        <div className="max-w-md space-y-1.5">
          <Label htmlFor={`${id}-p`}>Start from a procedure in your library</Label>
          <NativeSelect
            id={`${id}-p`}
            value={answers.procedureId}
            onChange={async (e) => {
              const chosen = e.target.value;
              const procedure = options.procedures[chosen];
              if (!procedure) return onChange(task, { ...answers, procedureId: "" });
              if (right.length && !(await confirmIt({ title: `Replace the right steps with the ones in "${procedure.title}"?`, confirm: "Replace the steps", cancel: "Keep my steps" }))) return onChange(task, { ...answers, procedureId: chosen });
              const steps = procedure.steps.map((text) => ({ id: newBlockId(), text: text.slice(0, 600) }));
              onChange({ ...task, steps: [...steps, ...task.steps.filter((s) => wrong.includes(s.id))].slice(0, 40) }, { ...answers, procedureId: chosen, correct: steps.map((s) => s.id).slice(0, 40) });
            }}
          >
            <option value="">None</option>
            {answers.procedureId && !options.procedures[answers.procedureId] && <option value={answers.procedureId}>One that&apos;s no longer in your library</option>}
            {Object.entries(options.procedures).map(([pid, p]) => (
              <option key={pid} value={pid}>
                {p.title}
              </option>
            ))}
          </NativeSelect>
          {missing.length > 0 && <p className="text-xs text-amber-800 dark:text-amber-200">Your policy rules call for {missing.map((p) => `"${p.name}"`).join(" and ")}.</p>}
        </div>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <p className="flex-1 text-sm font-medium">Right steps, in order</p>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={answers.ordered} onChange={(e) => onChange(task, { ...answers, ordered: e.target.checked })} />
              The order counts
            </label>
          </div>
          <ol className="space-y-2">{right.map((s, i) => row(s, i, true))}</ol>
          <AddButton disabled={task.steps.length >= 40} onClick={() => add(true)}>
            Add a right step
          </AddButton>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">Steps that don&apos;t belong</p>
          <ul className="space-y-2">{wrong.map((s, i) => row(s, i, false))}</ul>
          <AddButton disabled={task.steps.length >= 40} onClick={() => add(false)}>
            Add a wrong step
          </AddButton>
        </div>
      </AnswerSection>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Legal analysis
// ---------------------------------------------------------------------------------------------
function Pick({ label, value, choices, onChange, empty }: { label: string; value: string; choices: { id: string; label: string }[]; onChange: (id: string) => void; empty: string }) {
  return (
    <NativeSelect aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {value && !choices.some((c) => c.id === value) && <option value={value}>One that&apos;s no longer in your training set</option>}
      {choices.map((c) => (
        <option key={c.id} value={c.id}>
          {c.label}
        </option>
      ))}
    </NativeSelect>
  );
}

function Required({ checked, onChange }: { checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs">
      <input type="checkbox" className="size-3.5 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      They lose points without it
    </label>
  );
}

function LegalTaskForm({ task, answers, options, onChange }: Props<"legal">) {
  const { options: library } = useEditor();
  const id = useId();
  const set = (change: Partial<TaskKeyOf<"legal">>) => onChange(task, { ...answers, ...change });
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Trainees choose from your whole training set, and explain how the facts meet each statute. List the offenses, and the law the officer acts under.</p>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" className="size-4 accent-primary" checked={task.askCases} onChange={(e) => onChange({ ...task, askCases: e.target.checked })} />
          Ask which cases control
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="size-4 accent-primary" checked={task.askAction} onChange={(e) => onChange({ ...task, askAction: e.target.checked })} />
          Ask what the officer should do
        </label>
      </div>
      <AnswerSection label={HIDDEN}>
        <div className="space-y-2">
          <p className="text-sm font-medium">Statutes that apply</p>
          {answers.offenses.map((o, i) => {
            const degrees = options.degrees[o.sectionId] ?? [];
            const patch = (change: Partial<typeof o>) => set({ offenses: replace(answers.offenses, o, change) });
            return (
              <div key={o.id} className="space-y-2 rounded-lg border bg-background p-3">
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <Pick label={`Statute ${i + 1}`} value={o.sectionId} choices={library.statutes} empty="Choose a statute from your training set" onChange={(sectionId) => patch({ sectionId, degree: "" })} />
                  </div>
                  <RemoveButton label={`Remove statute ${i + 1}`} onClick={() => set({ offenses: answers.offenses.filter((x) => x !== o) })} />
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <div className="w-64">
                    <Input aria-label={`Degree of statute ${i + 1}`} list={`${id}-${o.id}`} value={o.degree} maxLength={200} placeholder="Degree, if it has one" onChange={(e) => patch({ degree: e.target.value })} />
                    <datalist id={`${id}-${o.id}`}>
                      {degrees.map((d) => (
                        <option key={d} value={d} />
                      ))}
                    </datalist>
                  </div>
                  <Required checked={o.required} onChange={(required) => patch({ required })} />
                </div>
                <Textarea aria-label={`How the facts meet statute ${i + 1}`} rows={2} maxLength={2000} value={o.reasoning} placeholder="How the facts meet each element" onChange={(e) => patch({ reasoning: e.target.value })} />
              </div>
            );
          })}
          <AddButton disabled={answers.offenses.length >= 20} onClick={() => set({ offenses: [...answers.offenses, { id: newBlockId(), sectionId: "", degree: "", required: true, reasoning: "" }] })}>
            Add a statute
          </AddButton>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">Tempting but wrong here</p>
          {answers.wrong.map((w, i) => (
            <div key={w.id} className="space-y-2 rounded-lg border bg-background p-3">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <Pick label={`Wrong offense ${i + 1}`} value={w.sectionId} choices={library.statutes} empty="Choose a statute from your training set" onChange={(sectionId) => set({ wrong: replace(answers.wrong, w, { sectionId }) })} />
                </div>
                <RemoveButton label={`Remove wrong offense ${i + 1}`} onClick={() => set({ wrong: answers.wrong.filter((x) => x !== w) })} />
              </div>
              <Input aria-label={`Why wrong offense ${i + 1} doesn't fit`} value={w.why} maxLength={2000} placeholder="Why it doesn't fit" onChange={(e) => set({ wrong: replace(answers.wrong, w, { why: e.target.value }) })} />
            </div>
          ))}
          <AddButton disabled={answers.wrong.length >= 20} onClick={() => set({ wrong: [...answers.wrong, { id: newBlockId(), sectionId: "", why: "" }] })}>
            Add one
          </AddButton>
        </div>
        {(task.askCases || answers.cases.length > 0) && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Cases that control</p>
            {answers.cases.map((c, i) => {
              const patch = (change: Partial<typeof c>) => set({ cases: replace(answers.cases, c, change) });
              return (
                <div key={c.id} className="space-y-2 rounded-lg border bg-background p-3">
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <Pick label={`Case ${i + 1}`} value={c.caseId} choices={library.cases} empty="Choose a case from your training set" onChange={(caseId) => patch({ caseId })} />
                    </div>
                    <RemoveButton label={`Remove case ${i + 1}`} onClick={() => set({ cases: answers.cases.filter((x) => x !== c) })} />
                  </div>
                  <Required checked={c.required} onChange={(required) => patch({ required })} />
                  <Textarea aria-label={`How case ${i + 1} applies`} rows={2} maxLength={2000} value={c.application} placeholder="Its rule, and how it applies to these facts" onChange={(e) => patch({ application: e.target.value })} />
                </div>
              );
            })}
            <AddButton disabled={answers.cases.length >= 20} onClick={() => set({ cases: [...answers.cases, { id: newBlockId(), caseId: "", required: true, application: "" }] })}>
              Add a case
            </AddButton>
          </div>
        )}
        {(task.askAction || answers.action) && (
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-action`}>What the officer should do, and why</Label>
            <Textarea id={`${id}-action`} rows={2} maxLength={2000} value={answers.action} onChange={(e) => set({ action: e.target.value })} />
          </div>
        )}
      </AnswerSection>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------------------------
function QuestionsTaskForm({ task, answers, onChange }: Props<"questions">) {
  const blank = { correct: [], explanation: "", model: "" };
  return (
    <div className="space-y-3">
      {task.questions.map((q, i) => (
        <QuestionForm
          key={q.id}
          n={i + 1}
          question={q}
          answer={answers.answers[q.id] ?? blank}
          allowShort
          onChange={(next, answer) => onChange({ ...task, questions: task.questions.map((x) => (x.id === q.id ? next : x)) }, { ...answers, answers: { ...answers.answers, [q.id]: answer } })}
          onRemove={() => onChange({ ...task, questions: task.questions.filter((x) => x.id !== q.id) }, { ...answers, answers: Object.fromEntries(Object.entries(answers.answers).filter(([k]) => k !== q.id)) })}
        />
      ))}
      <AddButton
        disabled={task.questions.length >= 30}
        onClick={() => {
          const q: Question = { id: newBlockId(), prompt: "", kind: "single", choices: [0, 1, 2].map(() => ({ id: newBlockId(), text: "" })) };
          onChange({ ...task, questions: [...task.questions, q] }, { ...answers, answers: { ...answers.answers, [q.id]: blank } });
        }}
      >
        Add question
      </AddButton>
    </div>
  );
}

type TaskFormProps = {
  task: Task;
  keys: ScenarioKeys;
  options: ScenarioOptions;
  /** The scenario's words, for checking where answers come from. */
  facts: string[];
  onChange: (task: Task, answers?: TaskKey) => void;
  /** Missing when AI isn't connected. */
  draftAnswers?: DraftAnswers;
  addNotes: (notes: string[]) => void;
};

/** The editing form for one task. */
export function TaskForm({ task, keys, options, facts, onChange, draftAnswers, addNotes }: TaskFormProps) {
  switch (task.type) {
    case "report":
      return <ReportTaskForm task={task} answers={keyOf(keys, task)} options={options} onChange={onChange} />;
    case "forms":
      return <FormsTaskForm task={task} answers={keyOf(keys, task)} options={options} onChange={onChange} facts={facts} draftAnswers={draftAnswers} addNotes={addNotes} />;
    case "procedure":
      return <ProcedureTaskForm task={task} answers={keyOf(keys, task)} options={options} onChange={onChange} />;
    case "legal":
      return <LegalTaskForm task={task} answers={keyOf(keys, task)} options={options} onChange={onChange} />;
    case "questions":
      return <QuestionsTaskForm task={task} answers={keyOf(keys, task)} options={options} onChange={onChange} />;
  }
}
