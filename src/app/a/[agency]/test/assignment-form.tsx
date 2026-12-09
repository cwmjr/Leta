"use client";

import { useId, useState, useSyncExternalStore, useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormMessage } from "@/components/forms/form-message";
import { PRESETS, summarizeRules, type AssignmentRules } from "@/lib/scenarios/rules";
import { DIFFICULTY_LABELS, type FormsMode, type ResultsMode, type ScenarioDifficulty } from "@/lib/scenarios/types";
import type { ActionState } from "@/lib/types";
import type { AssignmentInput } from "./actions";

export type AssignmentOptions = {
  categories: { id: string; name: string; scenarios: { id: string; title: string; difficulty: ScenarioDifficulty; practice: boolean }[] }[];
  modules: { id: string; title: string; lessons: number }[];
  courses: { id: string; title: string; lessons: number }[];
  trainees: { id: string; name: string; cohortId: string | null }[];
  cohorts: { id: string; name: string }[];
};

type Props = { initial: AssignmentInput; options: AssignmentOptions; save: (input: AssignmentInput) => Promise<ActionState>; isNew: boolean };

/** A stored time as a browser's date box wants it: local, without seconds. */
const toLocal = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocal = (value: string) => (value ? new Date(value).toISOString() : null);

const never = () => () => {};

/** A date and time where the reader is. The server doesn't know their time zone, so it's filled in by the browser. */
function LocalDateTime({ value, onChange, ...props }: Omit<React.ComponentProps<typeof Input>, "value" | "onChange" | "type"> & { value: string | null | undefined; onChange: (iso: string | null) => void }) {
  const shown = useSyncExternalStore(
    never,
    () => toLocal(value),
    () => "",
  );
  return <Input type="datetime-local" value={shown} onChange={(e) => onChange(fromLocal(e.target.value))} {...props} />;
}

const toggle = (ids: string[], id: string, on: boolean) => (on ? [...new Set([...ids, id])] : ids.filter((x) => x !== id));
const RULE_KEYS = ["forms_mode", "library_open", "tutor_allowed", "time_limit_minutes", "max_attempts", "results"] as const satisfies readonly (keyof AssignmentRules)[];

export function AssignmentForm({ initial, options, save, isNew }: Props) {
  const [a, setA] = useState(initial);
  const [state, setState] = useState<ActionState>({ ok: false });
  const [pending, startTransition] = useTransition();
  const id = useId();
  const set = (change: Partial<AssignmentInput>) => setA((now) => ({ ...now, ...change }));
  const preset = PRESETS.find((p) => RULE_KEYS.every((k) => p.rules[k] === a[k]))?.id;

  return (
    <form
      className="max-w-4xl space-y-8"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const result = await save(a);
          // It only comes back when something went wrong; otherwise it goes to the assignment.
          if (result) setState(result);
        });
      }}
    >
      <section className="space-y-4" aria-labelledby={`${id}-what`}>
        <h2 id={`${id}-what`} className="text-lg font-semibold">
          What to Assign
        </h2>
        {options.categories.length === 0 && options.modules.length === 0 && <p className="text-sm text-muted-foreground">Publish a scenario or a module first.</p>}
        {options.categories.map((c) => {
          const ids = c.scenarios.map((s) => s.id);
          const all = ids.length > 0 && ids.every((x) => a.scenarioIds.includes(x));
          return (
            <fieldset key={c.id || "none"} className="space-y-2 rounded-xl border p-4">
              <legend className="px-1 text-sm font-medium">{c.name}</legend>
              {ids.length > 1 && (
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" className="size-4 accent-primary" checked={all} onChange={(e) => set({ scenarioIds: e.target.checked ? [...new Set([...a.scenarioIds, ...ids])] : a.scenarioIds.filter((x) => !ids.includes(x)) })} />
                  All {ids.length} scenarios
                </label>
              )}
              <ul className="space-y-1.5">
                {c.scenarios.map((s) => (
                  <li key={s.id}>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" className="size-4 accent-primary" checked={a.scenarioIds.includes(s.id)} onChange={(e) => set({ scenarioIds: toggle(a.scenarioIds, s.id, e.target.checked) })} />
                      <span>
                        {s.title}{" "}
                        <span className="text-muted-foreground">
                          · {DIFFICULTY_LABELS[s.difficulty]}
                          {s.practice && " · also open for practice"}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {c.id && (
                <label className="flex items-center gap-2 border-t pt-2 text-sm">
                  <input type="checkbox" className="size-4 accent-primary" checked={a.categoryIds.includes(c.id)} onChange={(e) => set({ categoryIds: toggle(a.categoryIds, c.id, e.target.checked) })} />
                  Also add new test scenarios in this category as they&apos;re published, until it&apos;s due
                </label>
              )}
            </fieldset>
          );
        })}
        {options.courses.length > 0 && (
          <fieldset className="space-y-2 rounded-xl border p-4">
            <legend className="px-1 text-sm font-medium">Courses</legend>
            <ul className="space-y-1.5">
              {options.courses.map((c) => (
                <li key={c.id}>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4 accent-primary" checked={a.courseIds.includes(c.id)} onChange={(e) => set({ courseIds: toggle(a.courseIds, c.id, e.target.checked) })} />
                    <span>
                      {c.title} <span className="text-muted-foreground">· {c.lessons === 1 ? "1 lesson" : `${c.lessons} lessons`}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        )}
        {options.modules.length > 0 && (
          <fieldset className="space-y-2 rounded-xl border p-4">
            <legend className="px-1 text-sm font-medium">Modules to study</legend>
            <ul className="space-y-1.5">
              {options.modules.map((m) => (
                <li key={m.id}>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4 accent-primary" checked={a.moduleIds.includes(m.id)} onChange={(e) => set({ moduleIds: toggle(a.moduleIds, m.id, e.target.checked) })} />
                    <span>
                      {m.title} <span className="text-muted-foreground">· {m.lessons === 1 ? "1 lesson" : `${m.lessons} lessons`}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            {a.courseIds.length + a.moduleIds.length + a.lessonIds.length > 0 && a.scenarioIds.length + a.categoryIds.length > 0 && (
              <label className="flex items-center gap-2 border-t pt-2 text-sm">
                <input type="checkbox" className="size-4 accent-primary" checked={a.lessons_first} onChange={(e) => set({ lessons_first: e.target.checked })} />
                They have to finish these before the scenarios open
              </label>
            )}
          </fieldset>
        )}
      </section>


      <section className="space-y-3" aria-labelledby={`${id}-who`}>
        <h2 id={`${id}-who`} className="text-lg font-semibold">
          Who Gets It
        </h2>
        {options.trainees.length === 0 ? (
          <p className="text-sm text-muted-foreground">You have no trainees to assign work to yet.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => set({ traineeIds: a.traineeIds.length === options.trainees.length ? [] : options.trainees.map((t) => t.id) })}>
                {a.traineeIds.length === options.trainees.length ? "Nobody" : "Everyone"}
              </Button>
              {options.cohorts
                .map((c) => ({ ...c, members: options.trainees.filter((t) => t.cohortId === c.id).map((t) => t.id) }))
                .filter((c) => c.members.length)
                .map((c) => (
                  <Button key={c.id} type="button" variant="outline" size="sm" onClick={() => set({ traineeIds: [...new Set([...a.traineeIds, ...c.members])] })}>
                    Add {c.name} ({c.members.length})
                  </Button>
                ))}
            </div>
            <ul className="grid gap-1.5 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-3">
              {options.trainees.map((t) => (
                <li key={t.id}>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4 accent-primary" checked={a.traineeIds.includes(t.id)} onChange={(e) => set({ traineeIds: toggle(a.traineeIds, t.id, e.target.checked) })} />
                    {t.name}
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="space-y-4" aria-label="Assignment details">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-title`}>Assignment name</Label>
          <Input id={`${id}-title`} required maxLength={160} value={a.title} placeholder="Week 3: vehicle storage" onChange={(e) => set({ title: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-about`}>Instructions (optional)</Label>
          <Textarea id={`${id}-about`} rows={2} maxLength={4000} value={a.instructions} onChange={(e) => set({ instructions: e.target.value })} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-opens`}>Opens (optional)</Label>
            <LocalDateTime id={`${id}-opens`} value={a.opens_at} onChange={(opens_at) => set({ opens_at })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-due`}>Due date (optional)</Label>
            <LocalDateTime id={`${id}-due`} value={a.due_at} onChange={(due_at) => set({ due_at })} />
            <p className="text-xs text-muted-foreground">Work handed in later is marked late.</p>
          </div>
        </div>
      </section>

      {(a.scenarioIds.length > 0 || a.categoryIds.length > 0) && (
        <section className="space-y-4" aria-labelledby={`${id}-rules`}>
          <h2 id={`${id}-rules`} className="text-lg font-semibold">
            Test or Practice
          </h2>
          <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="Kind of assignment">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={preset === p.id}
                onClick={() => set(p.rules)}
                className={`rounded-xl border px-4 py-3 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 ${preset === p.id ? "border-primary bg-primary/5" : ""}`}
              >
                <span className="block font-medium">{p.label}</span>
                <span className="block text-sm text-muted-foreground">{p.hint}</span>
              </button>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            {preset ? "" : "Your own rules: "}
            {summarizeRules(a)}.
          </p>
          <details open={!preset} className="rounded-xl border px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium">Change the Rules</summary>
            <div className="mt-4 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={`${id}-results`}>Results</Label>
                  <NativeSelect id={`${id}-results`} value={a.results} onChange={(e) => set({ results: e.target.value as ResultsMode })}>
                    <option value="after_review">Hidden until staff show them</option>
                    <option value="immediate">Shown right away, with AI feedback</option>
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${id}-forms`}>Forms</Label>
                  <NativeSelect id={`${id}-forms`} value={a.forms_mode} onChange={(e) => set({ forms_mode: e.target.value as FormsMode })}>
                    <option value="identify">They work out which forms are needed</option>
                    <option value="shown">They&apos;re shown which forms to fill in</option>
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${id}-time`}>Minutes for each scenario</Label>
                  <Input id={`${id}-time`} type="number" min={5} max={600} value={a.time_limit_minutes ?? ""} placeholder="No limit" onChange={(e) => set({ time_limit_minutes: e.target.value ? Math.round(Number(e.target.value)) : null })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${id}-tries`}>Tries at each scenario</Label>
                  <Input id={`${id}-tries`} type="number" min={1} max={20} value={a.max_attempts ?? ""} placeholder="Any number" onChange={(e) => set({ max_attempts: e.target.value ? Math.round(Number(e.target.value)) : null })} />
                </div>
              </div>
              <div className="space-y-2 text-sm">
                <label className="flex items-center gap-2">
                  <input type="checkbox" className="size-4 accent-primary" checked={a.library_open} onChange={(e) => set({ library_open: e.target.checked, tutor_allowed: e.target.checked && a.tutor_allowed })} />
                  Open book: they can use the law, lessons and form guidance while they work
                </label>
                <label className={`flex items-center gap-2 ${a.library_open ? "" : "opacity-50"}`}>
                  <input type="checkbox" className="size-4 accent-primary" disabled={!a.library_open} checked={a.tutor_allowed} onChange={(e) => set({ tutor_allowed: e.target.checked })} />
                  They can ask the tutor
                </label>
              </div>
            </div>
          </details>
        </section>
      )}

      <FormMessage state={state} />
      <Button type="submit" disabled={pending}>
        {pending && <Loader2Icon className="animate-spin" aria-hidden />}
        {isNew ? `Assign it${a.traineeIds.length ? ` to ${a.traineeIds.length} ${a.traineeIds.length === 1 ? "trainee" : "trainees"}` : ""}` : "Save changes"}
      </Button>
      {!isNew && <p className="text-xs text-muted-foreground">Attempts that are already under way keep the rules they started with.</p>}
    </form>
  );
}
