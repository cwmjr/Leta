"use client";

import { useConfirm } from "@/components/ui/confirm";
import { useId, useState, useTransition } from "react";
import { ArrowDownIcon, ArrowUpIcon, Loader2Icon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormFiller } from "@/components/form-filler/form-filler";
import type { Question, Task, TaskOf } from "@/lib/scenarios/content";
import type { FormChoice, WorkspaceLibrary } from "@/lib/scenarios/types";
import { MAX_ANSWER_CHARS, MAX_REPORT_CHARS, responseOf, type ResponseOf, type TaskResponse, type Work } from "@/lib/scenarios/work";

type Props<T extends Task["type"]> = { task: TaskOf<T>; response: ResponseOf<T>; onChange: (response: ResponseOf<T>) => void };

const moved = <T,>(items: T[], from: number, to: number): T[] => {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};

function Ordering({ index, count, label, onMove, onRemove }: { index: number; count: number; label: string; onMove: (to: number) => void; onRemove?: () => void }) {
  return (
    <span className="flex shrink-0">
      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move "${label}" up`} disabled={index === 0} onClick={() => onMove(index - 1)}>
        <ArrowUpIcon aria-hidden />
      </Button>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move "${label}" down`} disabled={index === count - 1} onClick={() => onMove(index + 1)}>
        <ArrowDownIcon aria-hidden />
      </Button>
      {onRemove && (
        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Take out "${label}"`} onClick={onRemove}>
          <Trash2Icon aria-hidden />
        </Button>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------------------------
function ReportTask({ task, response, onChange }: Props<"report">) {
  const id = useId();
  return (
    <div className="space-y-5">
      <details className="rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer font-medium">What it&apos;s graded on</summary>
        <ul className="mt-2 space-y-2">
          {task.criteria.map((c) => (
            <li key={c.id}>
              <span className="font-medium">{c.title}</span> <span className="text-muted-foreground">({c.points} points)</span>
              {c.description && <span className="block text-muted-foreground">{c.description}</span>}
            </li>
          ))}
        </ul>
      </details>
      {task.sections.map((s) => (
        <div key={s.id} className="space-y-1.5">
          <Label htmlFor={`${id}-${s.id}`}>
            {s.title}
            {!s.required && <span className="font-normal text-muted-foreground"> (if it applies)</span>}
          </Label>
          {s.guidance && <p className="text-xs text-muted-foreground">{s.guidance}</p>}
          <Textarea
            id={`${id}-${s.id}`}
            maxLength={MAX_REPORT_CHARS}
            value={response.sections[s.id] ?? ""}
            onChange={(e) => onChange({ ...response, sections: { ...response.sections, [s.id]: e.target.value } })}
            className={`max-h-[70dvh] leading-relaxed ${task.sections.length === 1 ? "min-h-96" : s.required ? "min-h-56" : "min-h-24"}`}
          />
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------------------------
type LoadForm = (choice: FormChoice) => Promise<boolean>;
type FormsProps = Props<"forms"> & { library: WorkspaceLibrary; loadForm: LoadForm };

function FormsTask({ response, onChange, library, loadForm }: FormsProps) {
  const confirmIt = useConfirm();
  const id = useId();
  const [open, setOpen] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const identify = library.formsMode === "identify";
  const shown = identify ? response.forms.flatMap((f) => library.forms.find((c) => c.versionId === f.versionId) ?? []) : library.forms;
  const active = shown.find((f) => f.versionId === open) ?? shown[0];
  const values = response.forms.find((f) => f.versionId === active?.versionId)?.values ?? {};
  const form = active && library.loadedForms[active.versionId];

  const setValue = (key: string, value: string | boolean) => {
    if (!active) return;
    const entry = { formId: active.formId, versionId: active.versionId, values: { ...values, [key]: value } };
    onChange({ ...response, forms: response.forms.some((f) => f.versionId === active.versionId) ? response.forms.map((f) => (f.versionId === active.versionId ? entry : f)) : [...response.forms, entry] });
  };
  const add = (versionId: string) => {
    const choice = library.forms.find((f) => f.versionId === versionId);
    if (!choice || response.forms.some((f) => f.versionId === versionId)) return;
    startTransition(async () => {
      if (!(await loadForm(choice))) return void toast.error("That form couldn't be opened. Try again.");
      onChange({ type: "forms", forms: [...response.forms, { formId: choice.formId, versionId, values: {} }] });
      setOpen(versionId);
    });
  };

  return (
    <div className="space-y-4">
      {identify && (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-add`}>Which forms does this call need, if any? Add each one and fill it in.</Label>
          <div className="flex max-w-md items-center gap-2">
            <div className="flex-1">
              <NativeSelect id={`${id}-add`} value="" disabled={pending} onChange={(e) => add(e.target.value)}>
                <option value="">Choose a form to add</option>
                {library.forms.filter((f) => !response.forms.some((r) => r.versionId === f.versionId)).map((f) => (
                  <option key={f.versionId} value={f.versionId}>
                    {f.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            {pending && <Loader2Icon className="size-4 animate-spin" aria-label="Opening the form" />}
          </div>
          {response.forms.length === 0 && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={response.noFormsNeeded ?? false}
                disabled={pending}
                onChange={(e) => onChange({ ...response, noFormsNeeded: e.target.checked })}
                className="size-4 accent-primary"
              />
              No form needed
            </label>
          )}
        </div>
      )}
      {!identify && shown.length === 0 && <p className="text-sm text-muted-foreground">There are no forms to fill in for this call.</p>}
      {shown.length > 1 && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Forms">
          {shown.map((f) => (
            <Button key={f.versionId} type="button" variant={f.versionId === active?.versionId ? "secondary" : "ghost"} size="sm" aria-pressed={f.versionId === active?.versionId} onClick={() => setOpen(f.versionId)}>
              {f.name}
            </Button>
          ))}
        </div>
      )}
      {active && (
        <section aria-label={active.name} className="space-y-3">
          <div className="flex items-center gap-2">
            <h3 className="flex-1 font-medium">{active.name}</h3>
            {identify && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={async () => {
                  if (Object.values(values).some((v) => v !== "" && v !== false) && !(await confirmIt({ title: `Take out ${active.name}?`, body: "What you filled in on it is lost.", confirm: "Take it out", destructive: true }))) return;
                  onChange({ ...response, forms: response.forms.filter((f) => f.versionId !== active.versionId) });
                }}
              >
                <Trash2Icon aria-hidden />
                Take out
              </Button>
            )}
          </div>
          {form ? <FormFiller key={active.versionId} pages={form.pages} fields={form.fields} values={values} onChange={setValue} /> : <p className="text-sm text-muted-foreground">This form couldn&apos;t be loaded. Reload the page.</p>}
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Procedure
// ---------------------------------------------------------------------------------------------
function ProcedureTask({ task, response, onChange }: Props<"procedure">) {
  const textOf = new Map(task.steps.map((s) => [s.id, s.text]));
  const chosen = response.steps.filter((s) => textOf.has(s));
  const left = task.steps.filter((s) => !chosen.includes(s.id));
  const set = (steps: string[]) => onChange({ ...response, steps });
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <section aria-label="Steps to choose from" className="space-y-2">
        <h3 className="text-sm font-medium">Choose the steps that belong</h3>
        {left.length === 0 && <p className="text-sm text-muted-foreground">You&apos;ve chosen them all.</p>}
        <ul className="space-y-1.5">
          {left.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => set([...chosen, s.id])} className="flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
                <PlusIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                {s.text}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Your steps" className="space-y-2">
        <h3 className="text-sm font-medium">Your steps, in the order you&apos;d do them</h3>
        {chosen.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Nothing chosen yet.</p>
        ) : (
          <ol className="space-y-1.5">
            {chosen.map((s, i) => (
              <li key={s} className="flex items-center gap-2 rounded-lg border bg-card px-3 py-1.5 text-sm">
                <span className="w-5 text-muted-foreground tabular-nums">{i + 1}.</span>
                <span className="flex-1">{textOf.get(s)}</span>
                <Ordering index={i} count={chosen.length} label={textOf.get(s) ?? ""} onMove={(to) => set(moved(chosen, i, to))} onRemove={() => set(chosen.filter((x) => x !== s))} />
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Legal analysis
// ---------------------------------------------------------------------------------------------
const SHOWN = 8;

/** Finds something in a long list by typing part of it. */
function Finder({ label, placeholder, choices, onPick }: { label: string; placeholder: string; choices: { id: string; label: string }[]; onPick: (id: string) => void }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? choices.filter((c) => words.every((w) => c.label.toLowerCase().includes(w))) : [];
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} value={query} placeholder={placeholder} autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
      {words.length > 0 && (
        <ul className="divide-y rounded-lg border" aria-label="Matches">
          {found.slice(0, SHOWN).map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                onClick={() => {
                  onPick(c.id);
                  setQuery("");
                }}
              >
                <PlusIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                {c.label}
              </button>
            </li>
          ))}
          {found.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">Nothing matches.</li>}
          {found.length > SHOWN && <li className="px-3 py-2 text-xs text-muted-foreground">{found.length - SHOWN} more. Type more to narrow it down.</li>}
        </ul>
      )}
    </div>
  );
}

function LegalTask({ task, response, onChange, library }: Props<"legal"> & { library: WorkspaceLibrary }) {
  const id = useId();
  const set = (change: Partial<typeof response>) => onChange({ ...response, ...change });
  const statute = (sid: string) => library.statutes.find((s) => s.id === sid);
  return (
    <div className="space-y-6">
      <section aria-label="Statutes" className="space-y-3">
        <div>
          <h3 className="font-medium">Statutes</h3>
          <p className="text-sm text-muted-foreground">The offenses the facts support, and the law that lets you do what you decide to do.</p>
        </div>
        {response.offenses.map((o) => {
          const s = statute(o.sectionId);
          const patch = (change: Partial<typeof o>) => set({ offenses: response.offenses.map((x) => (x === o ? { ...x, ...change } : x)) });
          return (
            <div key={o.sectionId} className="space-y-3 rounded-lg border p-3">
              <div className="flex items-start gap-2">
                <p className="flex-1 text-sm font-medium">{s?.label ?? "A statute that's no longer listed"}</p>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Take out ${s?.label ?? "this statute"}`} onClick={() => set({ offenses: response.offenses.filter((x) => x !== o) })}>
                  <Trash2Icon aria-hidden />
                </Button>
              </div>
              <div className="max-w-xs space-y-1.5">
                <Label htmlFor={`${id}-${o.sectionId}-d`}>{s?.degrees.length ? "Degree" : "Degree, if it has one"}</Label>
                {s?.degrees.length ? (
                  <NativeSelect id={`${id}-${o.sectionId}-d`} value={o.degree} onChange={(e) => patch({ degree: e.target.value })}>
                    <option value="">Choose one</option>
                    {s.degrees.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </NativeSelect>
                ) : (
                  <Input id={`${id}-${o.sectionId}-d`} value={o.degree} maxLength={200} placeholder="Second degree felony" onChange={(e) => patch({ degree: e.target.value })} />
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-${o.sectionId}-r`}>How the facts meet it, element by element</Label>
                <Textarea id={`${id}-${o.sectionId}-r`} rows={4} maxLength={MAX_ANSWER_CHARS} value={o.reasoning} onChange={(e) => patch({ reasoning: e.target.value })} />
              </div>
            </div>
          );
        })}
        {response.offenses.length < 15 && (
          <Finder
            label={response.offenses.length ? "Add another statute" : "Which statutes apply?"}
            placeholder="Type a section number or a word from its name"
            choices={library.statutes.filter((s) => !response.offenses.some((o) => o.sectionId === s.id))}
            onPick={(sectionId) => set({ offenses: [...response.offenses, { sectionId, degree: "", reasoning: "" }] })}
          />
        )}
      </section>
      {task.askCases && (
        <section aria-label="Cases" className="space-y-3">
          <h3 className="font-medium">Controlling cases</h3>
          {response.cases.map((c) => {
            const name = library.cases.find((x) => x.id === c.caseId)?.label ?? "A case that's no longer listed";
            return (
              <div key={c.caseId} className="space-y-3 rounded-lg border p-3">
                <div className="flex items-start gap-2">
                  <p className="flex-1 text-sm font-medium">{name}</p>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Take out ${name}`} onClick={() => set({ cases: response.cases.filter((x) => x !== c) })}>
                    <Trash2Icon aria-hidden />
                  </Button>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${id}-${c.caseId}`}>Its rule, and how it applies here</Label>
                  <Textarea id={`${id}-${c.caseId}`} rows={3} maxLength={MAX_ANSWER_CHARS} value={c.application} onChange={(e) => set({ cases: response.cases.map((x) => (x === c ? { ...x, application: e.target.value } : x)) })} />
                </div>
              </div>
            );
          })}
          {response.cases.length < 15 && (
            <Finder
              label={response.cases.length ? "Add another case" : "Which cases control what you may do?"}
              placeholder="Type part of the case's name"
              choices={library.cases.filter((c) => !response.cases.some((x) => x.caseId === c.id))}
              onPick={(caseId) => set({ cases: [...response.cases, { caseId, application: "" }] })}
            />
          )}
        </section>
      )}
      {task.askAction && (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-action`}>What do you do, and why?</Label>
          <Textarea id={`${id}-action`} rows={4} maxLength={MAX_ANSWER_CHARS} value={response.action} placeholder="Arrest, cite, release, seek a warrant…" onChange={(e) => set({ action: e.target.value })} />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------------------------
function QuestionFields({ n, question: q, response, onChange }: { n: number; question: Question; response: ResponseOf<"questions">; onChange: (response: ResponseOf<"questions">) => void }) {
  const id = useId();
  const given = response.choices[q.id] ?? (q.kind === "order" ? q.choices.map((c) => c.id) : []);
  const choose = (choice: string[]) => onChange({ ...response, choices: { ...response.choices, [q.id]: choice } });
  if (q.kind === "short") {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id} className="leading-normal">
          {n}. {q.prompt}
        </Label>
        <Textarea id={id} rows={3} maxLength={MAX_ANSWER_CHARS} value={response.text[q.id] ?? ""} onChange={(e) => onChange({ ...response, text: { ...response.text, [q.id]: e.target.value } })} />
      </div>
    );
  }
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">
        {n}. {q.prompt}
        {q.kind === "multiple" && <span className="font-normal text-muted-foreground"> Choose every right answer.</span>}
        {q.kind === "order" && <span className="font-normal text-muted-foreground"> Put these in order.</span>}
      </legend>
      {q.kind === "order" ? (
        <ol className="space-y-1.5">
          {given.map((cid, i) => {
            const text = q.choices.find((c) => c.id === cid)?.text ?? "";
            return (
              <li key={cid} className="flex items-center gap-2 rounded-lg border bg-card px-3 py-1.5 text-sm">
                <span className="w-5 text-muted-foreground tabular-nums">{i + 1}.</span>
                <span className="flex-1">{text}</span>
                <Ordering index={i} count={given.length} label={text} onMove={(to) => choose(moved(given, i, to))} />
              </li>
            );
          })}
        </ol>
      ) : (
        <ul className="space-y-1.5">
          {q.choices.map((c) => (
            <li key={c.id}>
              <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-sm hover:bg-muted/50 ${given.includes(c.id) ? "border-primary" : ""}`}>
                <input
                  type={q.kind === "single" ? "radio" : "checkbox"}
                  name={`${id}-choice`}
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                  checked={given.includes(c.id)}
                  onChange={(e) => choose(q.kind === "single" ? [c.id] : e.target.checked ? [...given, c.id] : given.filter((x) => x !== c.id))}
                />
                {c.text}
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

// ---------------------------------------------------------------------------------------------
type TaskFieldsProps = { task: Task; work: Work; onChange: (response: TaskResponse) => void; library: WorkspaceLibrary; /** Adds a form to the library's loaded ones. */ loadForm: LoadForm };

/** Where a trainee does one task. */
export function TaskFields({ task, work, onChange, library, loadForm }: TaskFieldsProps) {
  const fields = (() => {
    switch (task.type) {
      case "report":
        return <ReportTask task={task} response={responseOf(work, task)} onChange={onChange} />;
      case "forms":
        return <FormsTask task={task} response={responseOf(work, task)} onChange={onChange} library={library} loadForm={loadForm} />;
      case "procedure":
        return <ProcedureTask task={task} response={responseOf(work, task)} onChange={onChange} />;
      case "legal":
        return <LegalTask task={task} response={responseOf(work, task)} onChange={onChange} library={library} />;
      case "questions":
        return (
          <div className="space-y-6">
            {task.questions.map((q, i) => (
              <QuestionFields key={q.id} n={i + 1} question={q} response={responseOf(work, task)} onChange={onChange} />
            ))}
          </div>
        );
    }
  })();
  return (
    <div className="space-y-4">
      {task.instructions && <p className="text-sm whitespace-pre-line">{task.instructions}</p>}
      {fields}
    </div>
  );
}
