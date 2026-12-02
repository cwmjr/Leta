"use client";

import { useMemo, useState } from "react";
import { FlaskConicalIcon } from "lucide-react";
import { NativeSelect } from "@/components/ui/native-select";
import { requirementsFor, type RuleForMatching } from "@/lib/policy/rules";
import type { RuleOptions } from "./rule-dialog";

/** Try a situation (category + events) and see which forms and procedures policy requires. */
export function SituationCheck({ rules, options }: { rules: (RuleForMatching & { name: string })[]; options: RuleOptions }) {
  const [categoryId, setCategoryId] = useState<string>("");
  const [events, setEvents] = useState<string[]>([]);
  const result = useMemo(
    () => requirementsFor(rules, { categoryId: categoryId || null, eventTagIds: events }),
    [rules, categoryId, events],
  );
  const name = (list: { id: string; label: string }[], id: string) => list.find((x) => x.id === id)?.label ?? "(deleted)";
  const ruleName = (id: string) => rules.find((r) => r.id === id)?.name ?? "";

  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <FlaskConicalIcon className="size-4 text-primary" aria-hidden />
        Check a situation
      </h2>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <NativeSelect aria-label="Category" className="w-48" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">Any category</option>
          {options.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </NativeSelect>
        {options.events.map((t) => {
          const on = events.includes(t.id);
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={on}
              onClick={() => setEvents((e) => (on ? e.filter((x) => x !== t.id) : [...e, t.id]))}
              className={`rounded-full border px-2.5 py-1 text-xs ${on ? "border-primary bg-primary/10" : "text-muted-foreground hover:bg-muted"}`}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      {result.forms.size === 0 && result.procedures.size === 0 ? (
        <p className="text-sm text-muted-foreground">No forms or procedures are required for this situation.</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {[...result.forms].map(([id, by]) => (
            <li key={`f-${id}`}>
              <span className="font-medium">Form: {name(options.forms, id)}</span>{" "}
              <span className="text-muted-foreground">(because of {by.map(ruleName).join(", ")})</span>
            </li>
          ))}
          {[...result.procedures].map(([id, by]) => (
            <li key={`p-${id}`}>
              <span className="font-medium">Procedure: {name(options.procedures, id)}</span>{" "}
              <span className="text-muted-foreground">(because of {by.map(ruleName).join(", ")})</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
