"use client";

import { useConfirm } from "@/components/ui/confirm";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, ChevronRightIcon, EyeIcon, Loader2Icon, PlusIcon, SaveIcon, SparklesIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SourceList } from "@/components/content/source-list";
import { FormMessage } from "@/components/forms/form-message";
import { CompliancePanel, PublishWithReason, showPart, useCompliance, usePublish, type ComplianceActions } from "@/components/studio/compliance";
import { EditorContext, type EditorOptions } from "@/components/studio/editor-context";
import { MarkdownField } from "@/components/studio/markdown-field";
import { RewriteDialog } from "@/components/studio/rewrite-dialog";
import { formatUsd } from "@/lib/ai/models";
import type { PublishState } from "@/lib/compliance/gate";
import { fixScenario } from "@/lib/compliance/parts";
import { isBlocking, type CheckState } from "@/lib/compliance/types";
import { libraryProblems } from "@/lib/learn/check";
import { SOURCE_CHANGED, type LessonForm } from "@/lib/learn/types";
import { TASK_HINTS, TASK_LABELS, TASK_TYPES, asBlocks, emptyTask, scenarioMinutes, scenarioProblems, type FormAnswers, type Scenario, type Task, type TaskKey, type TaskType } from "@/lib/scenarios/content";
import { SCENARIO_COST, factStrings } from "@/lib/scenarios/generate";
import type { PlayableVideo } from "@/lib/scenarios/types";
import { citedRefs, type TutorSource } from "@/lib/tutor/refs";
import type { ActionState } from "@/lib/types";
import type { FormAnswersState, ScenarioSaveState, ScenarioWriteState } from "../actions";
import { FactsForm } from "./facts-form";
import { TaskForm, type ScenarioOptions } from "./task-forms";

type Props = {
  slug: string;
  scenarioId: string;
  initial: Scenario;
  updatedAt: string;
  sources: TutorSource[];
  missing: string[];
  reviewNotes: string[];
  library: EditorOptions;
  options: ScenarioOptions;
  forms: Record<string, LessonForm>;
  check: CheckState;
  /** Who decided about findings, by id. */
  people: Record<string, string>;
  /** Whether there's a published version too. */
  isLive: boolean;
  canPublish: boolean;
  actions: ComplianceActions & {
    save: (scenario: Scenario, notes: string[], loadedAt: string) => Promise<ScenarioSaveState>;
    publish: (note: string) => Promise<PublishState>;
    discard: () => Promise<ActionState>;
    clearNotes: () => Promise<ActionState>;
    acceptSources: () => Promise<ScenarioSaveState>;
    findSources: (query: string, where: "law" | "policy") => Promise<{ sources: TutorSource[]; message?: string }>;
    loadForm: (formId: string) => Promise<LessonForm | null>;
    watch: (videoId: string) => Promise<PlayableVideo>;
    /** Missing when AI isn't connected. */
    write?: (instruction?: string) => Promise<ScenarioWriteState>;
    draftAnswers?: (scenario: Scenario, form: LessonForm, before: FormAnswers) => Promise<FormAnswersState>;
  };
};

export function ScenarioEditor({ slug, scenarioId, initial, updatedAt, sources: initialSources, missing: initiallyMissing, reviewNotes, library, options, forms: initialForms, check, people, isLive, canPublish, actions }: Props) {
  const confirmIt = useConfirm();
  const router = useRouter();
  const [scenario, setScenario] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(initial.content.tasks.length ? [] : ["facts"]));
  const [sources, setSources] = useState<ReadonlyMap<string, TutorSource>>(() => new Map(initialSources.map((s) => [s.ref, s])));
  const [missing, setMissing] = useState(initiallyMissing);
  const [notes, setNotes] = useState(reviewNotes);
  const [forms, setForms] = useState(initialForms);
  const [error, setError] = useState<ActionState>({ ok: false });
  const [pending, startTransition] = useTransition();
  const [doing, setDoing] = useState<"save" | "preview" | "publish" | "write" | null>(null);
  const compliance = useCompliance(check, actions);
  const serious = compliance.check?.findings.filter((f) => isBlocking(f) && !compliance.fixed.has(f.id)).length ?? 0;
  const publishing = usePublish({
    compliance,
    publish: actions.publish,
    onPublished: (message) => {
      toast.success(message, { action: { label: "Assign it", onClick: () => router.push(`/a/${slug}/test/assignments/new?scenario=${scenarioId}`) }, duration: 10_000 });
      router.refresh();
    },
    onError: setError,
  });
  const loadedAt = useRef(updatedAt);
  // Counts edits, so typing while a save is under way isn't mistaken for saved.
  const edits = useRef(0);
  const { findSources, loadForm: fetchForm } = actions;
  const { content, keys } = scenario;

  const change = (next: Scenario | ((now: Scenario) => Scenario)) => {
    edits.current++;
    setScenario(next);
    setDirty(true);
  };
  const addSources = useCallback((more: TutorSource[]) => setSources((now) => new Map([...now, ...more.map((s) => [s.ref, s] as const)])), []);
  const loadForm = useCallback(
    async (formId: string) => {
      const form = await fetchForm(formId);
      if (form) setForms((now) => ({ ...now, [form.versionId]: form }));
      return form;
    },
    [fetchForm],
  );
  const context = useMemo(() => ({ options: library, sources, findSources, addSources, forms, loadForm }), [library, sources, findSources, addSources, forms, loadForm]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const problems = useMemo(() => {
    const ids = (items: { id: string }[]) => Object.fromEntries(items.map((i) => [i.id, true]));
    const inLibrary = libraryProblems(asBlocks(scenario), { laws: ids(library.statutes), cases: ids(library.cases), procedures: ids(library.procedures), forms });
    return [...scenarioProblems(scenario), ...inLibrary.map((p) => ({ taskId: p.blockId.split(":")[0], message: p.message }))];
  }, [scenario, library, forms]);
  const facts = useMemo(() => factStrings(scenario), [scenario]);
  const order = citedRefs(keys.guide);
  const cited = order.flatMap((ref, i) => {
    const source = sources.get(ref);
    return source ? [{ number: i + 1, source }] : [];
  });
  const unknown = order.filter((ref) => !sources.has(ref) || missing.includes(ref));
  const outOfDate = cited.some((c) => c.source.warnings.includes(SOURCE_CHANGED));
  const total = problems.length + unknown.length;
  const weights = content.tasks.reduce((n, t) => n + t.weight, 0);

  const accept = (state: ScenarioSaveState) => {
    if (state.updatedAt) loadedAt.current = state.updatedAt;
    if (state.sources) addSources(state.sources);
    if (state.missing) setMissing(state.missing);
  };
  const save = async (): Promise<boolean> => {
    if (!dirty) return true;
    const at = edits.current;
    const result = await actions.save(scenario, notes, loadedAt.current);
    if (!result.ok) {
      setError(result);
      toast.error(result.message ?? "Couldn't save.");
      return false;
    }
    setError({ ok: false });
    accept(result);
    if (edits.current === at) setDirty(false);
    return true;
  };
  const run = (what: NonNullable<typeof doing>, action: () => Promise<void>) => {
    // Inside the transition it would only show once everything is done.
    setDoing(what);
    startTransition(async () => {
      try {
        await action();
      } catch {
        toast.error("The connection was lost. Check it and try again.");
      } finally {
        setDoing(null);
      }
    });
  };

  const writeWithAi = async (instruction: string): Promise<ActionState> => {
    if (!actions.write) return { ok: false };
    if (!(await save())) return { ok: false, message: "Your own changes couldn't be saved first, so nothing was written." };
    const result = await actions.write(instruction);
    if (!result.ok || !result.scenario) return result;
    accept(result);
    setScenario(result.scenario);
    setNotes(result.notes ?? []);
    setOpen(new Set(["facts"]));
    setDirty(false);
    const needed = Object.values(result.scenario.keys.tasks).flatMap((k) => (k.type === "forms" ? k.forms.map((f) => f.formId) : []));
    await Promise.all([...new Set(needed)].map(loadForm));
    toast.success(result.message);
    void compliance.run("written");
    return { ok: true };
  };

  const setTask = (task: Task, key?: TaskKey) =>
    change((now) => ({
      content: { ...now.content, tasks: now.content.tasks.map((t) => (t.id === task.id ? task : t)) },
      keys: key ? { ...now.keys, tasks: { ...now.keys.tasks, [task.id]: key } } : now.keys,
    }));
  const move = (from: number, to: number) =>
    change((now) => {
      const tasks = [...now.content.tasks];
      tasks.splice(to, 0, ...tasks.splice(from, 1));
      return { ...now, content: { ...now.content, tasks } };
    });
  const add = (type: TaskType) => {
    const { task, key } = emptyTask(type);
    change((now) => ({ content: { ...now.content, tasks: [...now.content.tasks, task] }, keys: { ...now.keys, tasks: { ...now.keys.tasks, [task.id]: key } } }));
    setOpen(new Set([task.id]));
  };
  const remove = (index: number) => {
    const task = content.tasks[index];
    const key = keys.tasks[task.id];
    change((now) => ({ content: { ...now.content, tasks: now.content.tasks.filter((t) => t.id !== task.id) }, keys: { ...now.keys, tasks: Object.fromEntries(Object.entries(now.keys.tasks).filter(([id]) => id !== task.id)) } }));
    toast(`Removed ${(task.title || TASK_LABELS[task.type]).toLowerCase()}.`, {
      action: {
        label: "Undo",
        onClick: () => change((now) => ({ content: { ...now.content, tasks: [...now.content.tasks.slice(0, index), task, ...now.content.tasks.slice(index)] }, keys: key ? { ...now.keys, tasks: { ...now.keys.tasks, [task.id]: key } } : now.keys })),
      },
    });
  };
  // One part open at a time keeps a long editor short enough to find your way around.
  const toggle = (id: string) => setOpen((o) => (o.has(id) ? new Set() : new Set([id])));

  const card = (id: string, label: string, name: React.ReactNode, own: string[], extra: React.ReactNode, body: React.ReactNode) => (
    <div className="rounded-xl border bg-card">
      <div className="flex flex-wrap items-center gap-1 p-2 pl-3">
        <button type="button" aria-expanded={open.has(id)} aria-controls={`edit-${id}`} onClick={() => toggle(id)} className="flex min-w-48 flex-1 items-center gap-2 rounded-md py-1 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          {open.has(id) ? <ChevronDownIcon className="size-4 shrink-0" aria-hidden /> : <ChevronRightIcon className="size-4 shrink-0" aria-hidden />}
          <span className="min-w-0">
            <span className="block text-xs text-muted-foreground">{label}</span>
            <span className="block truncate text-sm font-medium">{name}</span>
          </span>
        </button>
        {own.length > 0 && (
          <span className="flex items-center gap-1 px-2 text-xs text-destructive">
            <TriangleAlertIcon className="size-3.5" aria-hidden />
            {own.length} to fix
          </span>
        )}
        {extra}
      </div>
      {open.has(id) && (
        <div id={`edit-${id}`} className="space-y-4 border-t p-4">
          {own.length > 0 && (
            <ul className="space-y-1 text-sm text-destructive">
              {[...new Set(own)].map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
          {body}
        </div>
      )}
    </div>
  );

  return (
    <EditorContext value={context}>
      <div className="space-y-6">

        {actions.write && content.tasks.length === 0 && (
          <section className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
            <Button
              type="button"
              disabled={pending}
              onClick={() =>
                run("write", async () => {
                  const result = await writeWithAi("");
                  if (!result.ok) setError(result);
                })
              }
            >
              {doing === "write" ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
              {doing === "write" ? "Writing the scenario…" : content.media ? "Write the tasks and answers with AI" : "Write it with AI"}
            </Button>
            <p className="min-w-60 flex-1 text-xs text-muted-foreground" aria-live="polite">
              {doing === "write" ? "This takes two to four minutes. Keep this page open." : `Writes a draft from the plan above and your library, for about ${formatUsd(SCENARIO_COST)}. For a video, add its transcript first. Or write it yourself below.`}
            </p>
          </section>
        )}

        {(notes.length > 0 || content.tasks.length > 0) && (
          <section aria-labelledby="before-title" className="space-y-3">
            <h3 id="before-title" className="font-semibold">
              Before you publish
            </h3>
            {notes.length > 0 && (
              <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-800 dark:bg-amber-950">
                <div className="flex items-center gap-2">
                  <p className="flex-1 font-medium">What AI noticed while writing it</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={pending}
                    onClick={() =>
                      run("save", async () => {
                        const result = await actions.clearNotes();
                        if (result.ok) setNotes([]);
                        else toast.error(result.message ?? "Couldn't clear the notes.");
                      })
                    }
                  >
                    I&apos;ve read these
                  </Button>
                </div>
                <ul className="list-disc space-y-1 pl-5">
                  {notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </div>
            )}
            {content.tasks.length > 0 && (
              <CompliancePanel
                compliance={compliance}
                dirty={dirty}
                canDecide={canPublish}
                people={people}
                onOpen={(id) => showPart(id, (part) => setOpen(new Set([part])))}
                onFix={(f) => {
                  const next = fixScenario(scenario, { partId: f.part_id, quote: f.quote, replacement: f.replacement ?? "" });
                  if (next) change(next);
                  return next !== null;
                }}
              />
            )}
          </section>
        )}

        {card(
          "facts",
          "What trainees get",
          "Facts",
          problems.filter((p) => p.taskId === null).map((p) => p.message),
          null,
          <FactsForm scenario={scenario} videos={options.videos} watch={actions.watch} onChange={change} />,
        )}

        <section aria-labelledby="tasks-title" className="space-y-3">
          <h3 id="tasks-title" className="text-sm font-medium">
            Tasks
          </h3>
          <ol className="space-y-3">
            {content.tasks.map((task, i) => {
              const name = task.title || TASK_LABELS[task.type];
              return (
                <li key={task.id}>
                  {card(
                    task.id,
                    TASK_LABELS[task.type],
                    <>
                      {task.title || TASK_LABELS[task.type]} <span className="font-normal text-muted-foreground">· {weights ? Math.round((task.weight / weights) * 100) : 0}% of the score</span>
                    </>,
                    problems.filter((p) => p.taskId === task.id).map((p) => p.message),
                    <>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                        <ArrowUpIcon aria-hidden />
                      </Button>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${name} down`} disabled={i === content.tasks.length - 1} onClick={() => move(i, i + 1)}>
                        <ArrowDownIcon aria-hidden />
                      </Button>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${name}`} onClick={() => remove(i)}>
                        <Trash2Icon aria-hidden />
                      </Button>
                    </>,
                    <>
                      <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
                        <div className="space-y-1.5">
                          <Label htmlFor={`title-${task.id}`}>Heading (optional)</Label>
                          <Input id={`title-${task.id}`} value={task.title} maxLength={160} placeholder={TASK_LABELS[task.type]} onChange={(e) => setTask({ ...task, title: e.target.value })} />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor={`weight-${task.id}`}>Weight in the score</Label>
                          <Input id={`weight-${task.id}`} type="number" min={0} max={100} value={task.weight} onChange={(e) => setTask({ ...task, weight: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} />
                        </div>
                      </div>
                      <MarkdownField label="Instructions (optional)" value={task.instructions} rows={2} plain onChange={(instructions) => setTask({ ...task, instructions })} />
                      <TaskForm
                        task={task}
                        keys={keys}
                        options={options}
                        facts={facts}
                        onChange={setTask}
                        draftAnswers={actions.draftAnswers && ((form, before) => actions.draftAnswers!(scenario, form, before))}
                        addNotes={(more) => setNotes((n) => [...new Set([...n, ...more])])}
                      />
                    </>,
                  )}
                </li>
              );
            })}
          </ol>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {TASK_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                // One set of forms covers the whole situation.
                disabled={content.tasks.length >= 8 || (type === "forms" && content.tasks.some((t) => t.type === "forms"))}
                onClick={() => add(type)}
                className="flex items-start gap-2 rounded-lg border px-3 py-2 text-left transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
              >
                <PlusIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span>
                  <span className="block text-sm font-medium">{TASK_LABELS[type]}</span>
                  <span className="block text-xs text-muted-foreground">{TASK_HINTS[type]}</span>
                </span>
              </button>
            ))}
          </div>
        </section>

        {card(
          "guide",
          "Only staff see this",
          "Reviewer's guide",
          unknown.length ? [`Not in your library: ${unknown.join(", ")}. Remove or replace these citations.`] : [],
          null,
          <>
            <MarkdownField label="What the law and policy call for here, and why" value={keys.guide} rows={6} hint="Cite your sources, so whoever reviews the work can check them." onChange={(guide) => change((now) => ({ ...now, keys: { ...now.keys, guide } }))} />
            {outOfDate && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() =>
                  run("save", async () => {
                    if (!(await save())) return;
                    const result = await actions.acceptSources();
                    if (result.ok) {
                      accept(result);
                      toast.success(result.message);
                    } else toast.error(result.message ?? "That didn't work.");
                  })
                }
              >
                I&apos;ve checked it against the current text
              </Button>
            )}
            {cited.length > 0 && <SourceList slug={slug} items={cited} anchorFor={(ref) => `cited-${ref.replace(":", "-")}`} />}
          </>,
        )}

        <FormMessage state={error} />
        {publishing.why && canPublish && <PublishWithReason why={publishing.why} pending={pending} cancel={publishing.cancel} publish={(note) => run("publish", async () => void ((await save()) && (await publishing.go(note))))} />}
        <div className="sticky bottom-4 z-20 flex flex-wrap items-center gap-2 rounded-xl border bg-background p-3 shadow-lg">
          <p className="min-w-40 flex-1 text-xs text-muted-foreground" aria-live="polite">
            {content.tasks.length > 0 && `About ${scenarioMinutes(scenario)} minutes. `}
            {total > 0 ? `${total} ${total === 1 ? "thing" : "things"} to fix before it can be published.` : serious > 0 ? `${serious} serious ${serious === 1 ? "finding" : "findings"} to settle before it can be published.` : canPublish ? "Ready to publish." : "Ready for an admin to publish."}
          </p>
          {actions.write && content.tasks.length > 0 && (
            <RewriteDialog
              trigger={
                <Button type="button" variant="ghost" size="sm" disabled={pending}>
                  <SparklesIcon aria-hidden />
                  Rewrite
                </Button>
              }
              title="Rewrite the scenario with AI"
              description="Replaces the facts, the tasks and their answers. Your current draft is saved first but then overwritten, so this can't be undone."
              cost={SCENARIO_COST}
              run={writeWithAi}
            />
          )}
          {isLive && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={async () => {
                if (!(await confirmIt({ title: "Discard this draft?", body: "The published version stays as it is.", confirm: "Discard draft", cancel: "Keep editing", destructive: true }))) return;
                run("save", async () => {
                  const result = await actions.discard();
                  if (!result.ok) return void toast.error(result.message ?? "That didn't work.");
                  setDirty(false);
                  toast.success(result.message);
                  router.refresh();
                });
              }}
            >
              Discard draft
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending || content.tasks.length === 0}
            onClick={() =>
              run("preview", async () => {
                if (await save()) router.push(`/a/${slug}/studio/scenarios/${scenarioId}/preview`);
              })
            }
          >
            {doing === "preview" ? <Loader2Icon className="animate-spin" aria-hidden /> : <EyeIcon aria-hidden />}
            Try it
          </Button>
          <Button type="button" variant={canPublish ? "outline" : "default"} size="sm" disabled={pending || !dirty} onClick={() => run("save", async () => void ((await save()) && toast.success("Draft saved.")))}>
            {doing === "save" ? <Loader2Icon className="animate-spin" aria-hidden /> : <SaveIcon aria-hidden />}
            {dirty ? "Save draft" : "Saved"}
          </Button>
          {canPublish && (
            <Button
              type="button"
              size="sm"
              disabled={pending || compliance.checking || total > 0}
              onClick={async () => {
                if (notes.length && !(await confirmIt({ title: "Publish without reading AI's notes?", body: `There ${notes.length === 1 ? "is a note" : `are ${notes.length} notes`} under Before you publish that you haven't marked as read.`, confirm: "Publish anyway", cancel: "Read them first" }))) return;
                run("publish", async () => void ((await save()) && (await publishing.go())));
              }}
            >
              {doing === "publish" && <Loader2Icon className="animate-spin" aria-hidden />}
              {doing === "publish" && compliance.checking ? "Checking first…" : "Publish"}
            </Button>
          )}
        </div>
      </div>
    </EditorContext>
  );
}
