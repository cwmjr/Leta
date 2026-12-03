"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, ChevronRightIcon, EyeIcon, Loader2Icon, PlusIcon, SaveIcon, SparklesIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SourceList } from "@/components/content/source-list";
import { FormMessage } from "@/components/forms/form-message";
import { formatUsd } from "@/lib/ai/models";
import { BLOCK_HINTS, BLOCK_LABELS, citableText, emptyBlock, estimateMinutes, lessonProblems, type Block, type BlockKey, type BlockType, type LessonContent } from "@/lib/learn/blocks";
import { libraryProblems } from "@/lib/learn/check";
import { BLOCK_COST, LESSON_COST, MAX_INSTRUCTION_CHARS, canRewrite } from "@/lib/learn/generate";
import { SOURCE_CHANGED, type LessonForm } from "@/lib/learn/types";
import { citedRefs, type TutorSource } from "@/lib/tutor/refs";
import type { ActionState } from "@/lib/types";
import type { BlockState, SaveState, WriteState } from "../../actions";
import { BlockForm } from "./block-form";
import { EditorContext, type EditorOptions } from "./editor-context";

const BLOCK_ORDER: BlockType[] = ["text", "authority", "procedure", "worked_example", "fix_it", "practice", "knowledge_check", "form_walkthrough", "form_practice", "clip"];

type Props = {
  slug: string;
  lessonId: string;
  initial: LessonContent;
  updatedAt: string;
  sources: TutorSource[];
  missing: string[];
  reviewNotes: string[];
  options: EditorOptions;
  forms: Record<string, LessonForm>;
  /** Whether there's a published version too. */
  isLive: boolean;
  canPublish: boolean;
  actions: {
    save: (content: LessonContent, notes: string[], loadedAt: string) => Promise<SaveState>;
    publish: () => Promise<ActionState>;
    discard: () => Promise<ActionState>;
    clearNotes: () => Promise<ActionState>;
    acceptSources: () => Promise<SaveState>;
    findSources: (query: string, where: "law" | "policy") => Promise<{ sources: TutorSource[]; message?: string }>;
    loadForm: (formId: string) => Promise<LessonForm | null>;
    /** Missing when AI isn't connected. */
    write?: (instruction?: string) => Promise<WriteState>;
    rewriteBlock?: (content: LessonContent, blockId: string, instruction: string) => Promise<BlockState>;
  };
};

/** Asks AI to change something, with the cost shown first. */
function RewriteDialog({ trigger, title, description, cost, optional, run }: { trigger: React.ReactElement; title: string; description: string; cost: number; optional?: boolean; run: (instruction: string) => Promise<ActionState> }) {
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [state, setState] = useState<ActionState>({ ok: false });
  const [pending, startTransition] = useTransition();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Closing wouldn't stop the run, so stay until it's back.
        if (!pending) setOpen(next);
        if (next) setState({ ok: false });
      }}
    >
      <DialogTrigger render={trigger} />
      <DialogContent className="sm:max-w-lg">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            startTransition(async () => {
              const result = await run(instruction);
              if (result.ok) {
                setOpen(false);
                setInstruction("");
              } else setState(result);
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="rewrite-instruction">What should change{optional ? " (optional)" : ""}</Label>
            <Textarea id="rewrite-instruction" rows={3} maxLength={MAX_INSTRUCTION_CHARS} value={instruction} disabled={pending} placeholder="Make the facts about a traffic stop at night." onChange={(e) => setInstruction(e.target.value)} />
          </div>
          <FormMessage state={state} />
          <DialogFooter className="items-center">
            <p className="flex-1 text-xs text-muted-foreground" aria-live="polite">
              {pending ? "Writing… Keep this page open." : `About ${formatUsd(cost)}.`}
            </p>
            <Button type="submit" disabled={pending || (!optional && !instruction.trim())}>
              {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
              {pending ? "Writing…" : "Write it"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LessonEditor({ slug, lessonId, initial, updatedAt, sources: initialSources, missing: initiallyMissing, reviewNotes, options, forms: initialForms, isLive, canPublish, actions }: Props) {
  const router = useRouter();
  const [content, setContent] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(initial.blocks.length === 1 ? [initial.blocks[0].id] : []));
  const [sources, setSources] = useState<ReadonlyMap<string, TutorSource>>(() => new Map(initialSources.map((s) => [s.ref, s])));
  const [missing, setMissing] = useState(initiallyMissing);
  const [notes, setNotes] = useState(reviewNotes);
  const [forms, setForms] = useState(initialForms);
  const [error, setError] = useState<ActionState>({ ok: false });
  const [pending, startTransition] = useTransition();
  const [doing, setDoing] = useState<"save" | "preview" | "publish" | "write" | null>(null);
  const loadedAt = useRef(updatedAt);
  // Counts edits, so typing while a save is under way isn't mistaken for saved.
  const edits = useRef(0);
  const { findSources, loadForm: fetchForm } = actions;

  const change = (next: LessonContent | ((now: LessonContent) => LessonContent)) => {
    edits.current++;
    setContent(next);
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
  const context = useMemo(() => ({ options, sources, findSources, addSources, forms, loadForm }), [options, sources, findSources, addSources, forms, loadForm]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const problems = useMemo(() => {
    const ids = (items: { id: string }[]) => Object.fromEntries(items.map((i) => [i.id, true]));
    return [...lessonProblems(content), ...libraryProblems(content, { laws: ids(options.statutes), cases: ids(options.cases), procedures: ids(options.procedures), forms })];
  }, [content, options, forms]);
  const order = citedRefs(citableText(content.blocks));
  const cited = order.flatMap((ref, i) => {
    const source = sources.get(ref);
    return source ? [{ number: i + 1, source }] : [];
  });
  const unknown = order.filter((ref) => !sources.has(ref) || missing.includes(ref));
  const outOfDate = cited.some((c) => c.source.warnings.includes(SOURCE_CHANGED));

  /** Takes what the server has now as the saved state. */
  const accept = (state: SaveState) => {
    if (state.updatedAt) loadedAt.current = state.updatedAt;
    if (state.sources) addSources(state.sources);
    if (state.missing) setMissing(state.missing);
  };
  const save = async (): Promise<boolean> => {
    if (!dirty) return true;
    const at = edits.current;
    const result = await actions.save(content, notes, loadedAt.current);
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
  const run = (what: NonNullable<typeof doing>, action: () => Promise<void>) =>
    startTransition(async () => {
      setDoing(what);
      try {
        await action();
      } catch {
        toast.error("The connection was lost. Check it and try again.");
      } finally {
        setDoing(null);
      }
    });

  const writeLesson = async (instruction: string): Promise<ActionState> => {
    if (!actions.write) return { ok: false };
    if (!(await save())) return { ok: false, message: "Your own changes couldn't be saved first, so nothing was rewritten." };
    const result = await actions.write(instruction);
    if (!result.ok || !result.content) return result;
    accept(result);
    setContent(result.content);
    setNotes(result.notes ?? []);
    setOpen(new Set());
    setDirty(false);
    // Form exercises need their form's cells and pages.
    await Promise.all([...new Set(result.content.blocks.flatMap((b) => (b.type === "form_walkthrough" || b.type === "form_practice" ? [b.formId] : [])))].map(loadForm));
    toast.success(result.message);
    return { ok: true };
  };

  const setBlock = (index: number, block: Block, key?: BlockKey) =>
    change((now) => ({
      blocks: now.blocks.map((b, i) => (i === index ? block : b)),
      keys: key ? { ...now.keys, [block.id]: key } : now.keys,
    }));
  const move = (from: number, to: number) =>
    change((now) => {
      const blocks = [...now.blocks];
      blocks.splice(to, 0, ...blocks.splice(from, 1));
      return { ...now, blocks };
    });
  const add = (type: BlockType) => {
    const { block, key } = emptyBlock(type);
    change((now) => ({ blocks: [...now.blocks, block], keys: key ? { ...now.keys, [block.id]: key } : now.keys }));
    setOpen((o) => new Set(o).add(block.id));
  };
  const remove = (index: number) => {
    const block = content.blocks[index];
    const before = content;
    change((now) => ({ blocks: now.blocks.filter((b) => b.id !== block.id), keys: Object.fromEntries(Object.entries(now.keys).filter(([id]) => id !== block.id)) }));
    toast(`Removed ${block.title || BLOCK_LABELS[block.type].toLowerCase()}.`, { action: { label: "Undo", onClick: () => change((now) => ({ blocks: [...now.blocks.slice(0, index), block, ...now.blocks.slice(index)], keys: { ...now.keys, ...(before.keys[block.id] && { [block.id]: before.keys[block.id] }) } })) } });
  };
  const toggle = (id: string) =>
    setOpen((o) => {
      const next = new Set(o);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const total = problems.length + unknown.length;

  return (
    <EditorContext value={context}>
      <div className="space-y-6">
        {notes.length > 0 && (
          <section aria-labelledby="notes-title" className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-800 dark:bg-amber-950">
            <div className="flex items-center gap-2">
              <h3 id="notes-title" className="flex-1 font-medium">
                From the AI writer, for you to check
              </h3>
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
          </section>
        )}

        {actions.write && content.blocks.length === 0 && (
          <section className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
            <Button
              type="button"
              disabled={pending}
              onClick={() =>
                run("write", async () => {
                  const result = await writeLesson("");
                  if (!result.ok) setError(result);
                })
              }
            >
              {doing === "write" ? <Loader2Icon className="animate-spin" aria-hidden /> : <SparklesIcon aria-hidden />}
              {doing === "write" ? "Writing the lesson…" : "Write it with AI"}
            </Button>
            <p className="min-w-60 flex-1 text-xs text-muted-foreground" aria-live="polite">
              {doing === "write" ? "This takes one to three minutes. Keep this page open." : `Writes a draft from the plan above and your library, for about ${formatUsd(LESSON_COST)}. Or add blocks yourself.`}
            </p>
          </section>
        )}

        <ol className="space-y-3">
          {content.blocks.map((block, i) => {
            const isOpen = open.has(block.id);
            const own = problems.filter((p) => p.blockId === block.id);
            const name = block.title || BLOCK_LABELS[block.type];
            return (
              <li key={block.id} className="rounded-xl border bg-card">
                <div className="flex flex-wrap items-center gap-1 p-2 pl-3">
                  <button type="button" aria-expanded={isOpen} aria-controls={`edit-${block.id}`} onClick={() => toggle(block.id)} className="flex min-w-48 flex-1 items-center gap-2 rounded-md py-1 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                    {isOpen ? <ChevronDownIcon className="size-4 shrink-0" aria-hidden /> : <ChevronRightIcon className="size-4 shrink-0" aria-hidden />}
                    <span className="min-w-0">
                      <span className="block text-xs text-muted-foreground">{BLOCK_LABELS[block.type]}</span>
                      <span className="block truncate text-sm font-medium">{block.title || <span className="font-normal text-muted-foreground">No heading</span>}</span>
                    </span>
                  </button>
                  {own.length > 0 && (
                    <span className="flex items-center gap-1 px-2 text-xs text-destructive">
                      <TriangleAlertIcon className="size-3.5" aria-hidden />
                      {own.length} to fix
                    </span>
                  )}
                  {actions.rewriteBlock && canRewrite(block.type) && (
                    <RewriteDialog
                      trigger={
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Rewrite ${name} with AI`} disabled={pending}>
                          <SparklesIcon aria-hidden />
                        </Button>
                      }
                      title={`Rewrite "${name}" with AI`}
                      description="AI rewrites this block from your library and puts it in its place. You can undo it, and nothing is saved until you save."
                      cost={BLOCK_COST}
                      optional
                      run={async (instruction) => {
                        const result = await actions.rewriteBlock!(content, block.id, instruction);
                        if (!result.ok || !result.block) return result;
                        const before = { block, key: content.keys[block.id] };
                        addSources(result.sources ?? []);
                        setBlock(i, result.block, result.key);
                        setOpen((o) => new Set(o).add(block.id));
                        if (result.notes?.length) setNotes((n) => [...new Set([...n, ...result.notes!])]);
                        toast.success("Block rewritten.", { duration: 15_000, action: { label: "Undo", onClick: () => setBlock(i, before.block, before.key) } });
                        return { ok: true };
                      }}
                    />
                  )}
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                    <ArrowUpIcon aria-hidden />
                  </Button>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${name} down`} disabled={i === content.blocks.length - 1} onClick={() => move(i, i + 1)}>
                    <ArrowDownIcon aria-hidden />
                  </Button>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${name}`} onClick={() => remove(i)}>
                    <Trash2Icon aria-hidden />
                  </Button>
                </div>
                {isOpen && (
                  <div id={`edit-${block.id}`} className="space-y-4 border-t p-4">
                    {own.length > 0 && (
                      <ul className="space-y-1 text-sm text-destructive">
                        {own.map((p) => (
                          <li key={p.message}>{p.message}</li>
                        ))}
                      </ul>
                    )}
                    <div className="space-y-1.5">
                      <Label htmlFor={`title-${block.id}`}>Heading (optional)</Label>
                      <Input id={`title-${block.id}`} value={block.title} maxLength={160} onChange={(e) => setBlock(i, { ...block, title: e.target.value })} />
                    </div>
                    <BlockForm block={block} answers={content.keys[block.id]} onChange={(b, k) => setBlock(i, b, k)} />
                  </div>
                )}
              </li>
            );
          })}
        </ol>

        <section aria-labelledby="add-title" className="space-y-2">
          <h3 id="add-title" className="text-sm font-medium">
            Add a block
          </h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {BLOCK_ORDER.map((type) => (
              <button
                key={type}
                type="button"
                disabled={content.blocks.length >= 60}
                onClick={() => add(type)}
                className="flex items-start gap-2 rounded-lg border px-3 py-2 text-left transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
              >
                <PlusIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span>
                  <span className="block text-sm font-medium">{BLOCK_LABELS[type]}</span>
                  <span className="block text-xs text-muted-foreground">{BLOCK_HINTS[type]}</span>
                </span>
              </button>
            ))}
          </div>
        </section>

        {(cited.length > 0 || unknown.length > 0) && (
          <section aria-labelledby="sources-title" className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 id="sources-title" className="flex-1 text-sm font-medium">
                Sources it cites
              </h3>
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
            </div>
            {unknown.length > 0 && <p className="text-sm text-destructive">Not in your library: {unknown.join(", ")}. Remove or replace these citations.</p>}
            <SourceList slug={slug} items={cited} anchorFor={(ref) => `cited-${ref.replace(":", "-")}`} />
          </section>
        )}

        <FormMessage state={error} />
        <div className="sticky bottom-4 z-20 flex flex-wrap items-center gap-2 rounded-xl border bg-background p-3 shadow-lg">
          <p className="min-w-40 flex-1 text-xs text-muted-foreground" aria-live="polite">
            {content.blocks.length === 0 ? "Nothing here yet." : `About ${estimateMinutes(content.blocks)} minutes. `}
            {content.blocks.length > 0 && (total > 0 ? `${total} ${total === 1 ? "thing" : "things"} to fix before it can be published.` : canPublish ? "Ready to publish." : "Ready for an admin to publish.")}
          </p>
          {actions.write && content.blocks.length > 0 && (
            <RewriteDialog
              trigger={
                <Button type="button" variant="ghost" size="sm" disabled={pending}>
                  <SparklesIcon aria-hidden />
                  Rewrite
                </Button>
              }
              title="Rewrite the lesson with AI"
              description="Replaces the whole draft. Your current draft is saved first but then overwritten, so this can't be undone. To change one part, rewrite just that block."
              cost={LESSON_COST}
              run={writeLesson}
            />
          )}
          {isLive && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => {
                if (!window.confirm("Discard this draft? The published version stays as it is.")) return;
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
            disabled={pending || content.blocks.length === 0}
            onClick={() =>
              run("preview", async () => {
                if (await save()) router.push(`/a/${slug}/studio/lessons/${lessonId}/preview`);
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
              disabled={pending || total > 0 || content.blocks.length === 0}
              onClick={() => {
                if (notes.length && !window.confirm(`The AI writer left ${notes.length === 1 ? "a note" : `${notes.length} notes`} you haven't marked as read. Publish anyway?`)) return;
                run("publish", async () => {
                  if (!(await save())) return;
                  const result = await actions.publish();
                  if (!result.ok) {
                    setError(result);
                    return;
                  }
                  toast.success(result.message);
                  router.refresh();
                });
              }}
            >
              {doing === "publish" && <Loader2Icon className="animate-spin" aria-hidden />}
              Publish
            </Button>
          )}
        </div>
      </div>
    </EditorContext>
  );
}
