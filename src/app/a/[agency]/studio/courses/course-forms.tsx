"use client";

import { useId, useState, useTransition } from "react";
import { Loader2Icon, PlusIcon, XIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { useActionForm } from "@/components/forms/use-action-form";
import { addPart, courseLessons, partKey, type CoursePart } from "@/lib/learn/courses";
import type { ActionState } from "@/lib/types";
import { OrderButtons } from "../order-buttons";
import type { CourseInput } from "./actions";

export function NewCourseDialog({ create }: { create: (prev: ActionState, formData: FormData) => Promise<ActionState> }) {
  const [state, form] = useActionForm(create);
  return (
    <Dialog>
      <DialogTrigger className={buttonVariants({ size: "sm" })}>
        <PlusIcon aria-hidden />
        New course
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form {...form} className="space-y-4">
          <DialogHeader>
            <DialogTitle>New Course</DialogTitle>
            <DialogDescription>Name it, then add the modules and lessons it covers.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="course-title">Name</Label>
            <Input id="course-title" name="title" required maxLength={160} placeholder="Intro to Report Writing" />
            <FieldError state={state} name="title" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="course-description">Description (optional)</Label>
            <Textarea id="course-description" name="description" rows={3} maxLength={2000} />
            <FieldError state={state} name="description" />
          </div>
          <FormMessage state={state} />
          <DialogFooter>
            <SubmitButton pendingLabel="Creating…">Create course</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A module the course can draw on. `open`: trainees can see it now. */
export type ModuleChoice = { id: string; title: string; open: boolean; archived: boolean; lessons: { id: string; title: string; open: boolean }[] };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const toItems = (parts: CoursePart[]) => parts.map((p, sort_order) => ({ course_id: "", sort_order, module_id: p.kind === "module" ? p.id : null, lesson_id: p.kind === "lesson" ? p.id : null }));

export function CourseEditor({ initial, modules, save }: { initial: CourseInput; modules: ModuleChoice[]; save: (input: CourseInput) => Promise<ActionState> }) {
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [parts, setParts] = useState<CoursePart[]>(initial.parts);
  const [pick, setPick] = useState("");
  const [saved, setSaved] = useState(() => JSON.stringify(initial));
  const [state, setState] = useState<ActionState>({ ok: false });
  const [pending, startTransition] = useTransition();
  const id = useId();

  const current: CourseInput = { title, description, parts };
  const dirty = JSON.stringify(current) !== saved;
  const moduleById = new Map(modules.map((m) => [m.id, m]));
  const lessonById = new Map(modules.flatMap((m) => m.lessons.map((l) => [l.id, { ...l, module: m }] as const)));
  const moduleOf = (lessonId: string) => lessonById.get(lessonId)?.module.id;
  const has = (p: CoursePart) => parts.some((x) => partKey(x) === partKey(p)) || (p.kind === "lesson" && parts.some((x) => x.kind === "module" && x.id === moduleOf(p.id)));
  const open = modules.filter((m) => m.open).map((m) => ({ module: { id: m.id }, lessons: m.lessons.filter((l) => l.open) }));
  const forTrainees = courseLessons("", toItems(parts), open).length;

  const change = (next: CoursePart[]) => {
    setParts(next);
    setState({ ok: false });
  };
  const move = (from: number, to: number) => {
    const next = [...parts];
    next.splice(to, 0, ...next.splice(from, 1));
    change(next);
  };
  const add = () => {
    const [kind, partId] = pick.split(":");
    if ((kind === "module" || kind === "lesson") && partId) change(addPart(parts, { kind, id: partId }, moduleOf));
    setPick("");
  };

  /** What a row is, and why trainees might not get it. */
  const describe = (p: CoursePart): { title: string; note: string; warning: string | null } => {
    if (p.kind === "module") {
      const m = moduleById.get(p.id);
      if (!m) return { title: "A module that was deleted", note: "Module", warning: "Remove it" };
      const live = m.lessons.filter((l) => l.open).length;
      return {
        title: m.title,
        note: `Module · ${plural(m.lessons.length, "lesson")}${live > 0 && live < m.lessons.length ? `, ${live} published` : ""}`,
        warning: m.archived ? "Archived, so trainees don't get it" : !m.open ? "Not published, so trainees don't get it yet" : live === 0 ? "No published lessons yet" : null,
      };
    }
    const l = lessonById.get(p.id);
    if (!l) return { title: "A lesson that was deleted", note: "Lesson", warning: "Remove it" };
    return {
      title: l.title,
      note: `Lesson from ${l.module.title}`,
      warning: !l.module.open ? "Its module isn't published, so trainees don't get it yet" : !l.open ? "Not published, so trainees don't get it yet" : null,
    };
  };

  return (
    <form
      className="max-w-3xl space-y-8"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const result = await save(current);
          setState(result);
          if (result.ok) setSaved(JSON.stringify(current));
        });
      }}
    >
      <section className="space-y-4" aria-label="Course details">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-title`}>Name</Label>
          <Input id={`${id}-title`} required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-about`}>Description (optional)</Label>
          <Textarea id={`${id}-about`} rows={2} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby={`${id}-parts`}>
        <div className="space-y-1">
          <h2 id={`${id}-parts`} className="text-lg font-semibold">
            In This Course
          </h2>
          <p className="text-sm text-muted-foreground">Trainees work through it in this order. {parts.length > 0 && `${plural(forTrainees, "lesson")} for trainees now.`}</p>
        </div>
        {parts.length === 0 ? (
          <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">Nothing in it yet. Add modules or lessons below.</p>
        ) : (
          <ol className="divide-y rounded-xl border">
            {parts.map((p, i) => {
              const { title: name, note, warning } = describe(p);
              return (
                <li key={partKey(p)} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
                  <div className="min-w-48 flex-1">
                    <p className="text-sm font-medium">{name}</p>
                    <p className="text-xs text-muted-foreground">
                      {note}
                      {warning && <span className="text-amber-700 dark:text-amber-400"> · {warning}</span>}
                    </p>
                  </div>
                  <OrderButtons index={i} count={parts.length} label={name} move={move} />
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${name}`} onClick={() => change(parts.filter((x) => partKey(x) !== partKey(p)))}>
                    <XIcon aria-hidden />
                  </Button>
                </li>
              );
            })}
          </ol>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-64 flex-1 space-y-1.5">
            <Label htmlFor={`${id}-add`}>Add a module or lesson</Label>
            <NativeSelect id={`${id}-add`} value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose one…</option>
              {modules.map((m) => (
                <optgroup key={m.id} label={m.open ? m.title : `${m.title} (not published)`}>
                  <option value={`module:${m.id}`} disabled={has({ kind: "module", id: m.id })}>
                    Whole module · {plural(m.lessons.length, "lesson")}
                  </option>
                  {m.lessons.map((l) => (
                    <option key={l.id} value={`lesson:${l.id}`} disabled={has({ kind: "lesson", id: l.id })}>
                      {l.title}
                      {!l.open && " (not published)"}
                    </option>
                  ))}
                </optgroup>
              ))}
            </NativeSelect>
          </div>
          <Button type="button" variant="outline" disabled={!pick} onClick={add}>
            <PlusIcon aria-hidden />
            Add
          </Button>
        </div>
        {modules.length === 0 && <p className="text-sm text-muted-foreground">Create a module in the Studio first.</p>}
      </section>

      <div className="space-y-3">
        <FormMessage state={state} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending || !dirty}>
            {pending && <Loader2Icon className="animate-spin" aria-hidden />}
            Save course
          </Button>
          {dirty && !pending && <p className="text-sm text-muted-foreground">You have unsaved changes.</p>}
        </div>
      </div>
    </form>
  );
}
