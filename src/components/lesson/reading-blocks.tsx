"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { AlertTriangleIcon, ExternalLinkIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { MermaidDiagram } from "@/components/diagrams/mermaid-diagram";
import { FormFiller, type FillValues } from "@/components/form-filler/form-filler";
import { TreatmentBadge } from "@/components/law/badges";
import { LawText } from "@/components/law/law-text";
import { QuotedList, SourceQuote } from "@/components/law/quoted-list";
import { annotate } from "@/lib/learn/annotate";
import type { BlockOf } from "@/lib/learn/blocks";
import { LessonText, useLesson } from "./context";

/** Shown when something a lesson uses has since been removed from the library. */
export function Unavailable({ what }: { what: string }) {
  const { slug } = useLesson();
  return (
    <p className="flex items-start gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
      <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      {what} isn&apos;t {slug ? <>in your agency&apos;s library</> : "available"} any more.
    </p>
  );
}

/** The situation an exercise is based on. */
export function Facts({ text }: { text: string }) {
  if (!text.trim()) return null;
  return (
    <div className="rounded-lg border bg-muted/40 p-4">
      <h3 className="mb-2 text-xs font-medium text-muted-foreground uppercase">Facts</h3>
      <p className="text-sm leading-relaxed whitespace-pre-line">{text}</p>
    </div>
  );
}

const OpenLink = ({ href }: { href: string }) => (
  <Link href={href} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:underline">
    Open <ExternalLinkIcon className="size-3" aria-hidden />
  </Link>
);

export function AuthorityBlock({ block }: { block: BlockOf<"authority"> }) {
  const { slug, library } = useLesson();
  if (block.kind === "law") {
    const law = library.laws[block.sourceId];
    if (!law) return <Unavailable what="This statute" />;
    return (
      <div className="space-y-4">
        <LessonText text={block.note} />
        <div className="space-y-4 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex-1 font-medium">
              {law.citation} {law.heading}
            </h3>
            {law.removed && <Badge variant="destructive">No longer in the code</Badge>}
            {slug && <OpenLink href={`/a/${slug}/law/sections/${law.id}`} />}
          </div>
          {law.elements.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-sm font-medium">What you must be able to show</h4>
              <QuotedList items={law.elements} />
            </div>
          )}
          {law.degrees.length > 0 && (
            <ul className="space-y-2 text-sm">
              {law.degrees.map((d) => (
                <li key={d.id}>
                  <span className="font-medium">{d.degree}</span>
                  {d.when && `: ${d.when}`}
                  <SourceQuote quote={d.quote} verified={d.quote_verified} />
                </li>
              ))}
            </ul>
          )}
          {law.note && <p className="text-sm whitespace-pre-line">{law.note}</p>}
          <details open={law.elements.length === 0}>
            <summary className="cursor-pointer text-sm font-medium">Text of the section</summary>
            <LawText body={law.body} className="pt-3" />
          </details>
        </div>
      </div>
    );
  }
  const c = library.cases[block.sourceId];
  if (!c) return <Unavailable what="This case" />;
  return (
    <div className="space-y-4">
      <LessonText text={block.note} />
      <div className="space-y-4 rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="flex-1 font-medium">
            {c.name} <span className="text-sm font-normal text-muted-foreground">{[c.citation, c.court].filter(Boolean).join(" · ")}</span>
          </h3>
          <TreatmentBadge treatment={c.treatment} />
          {slug && <OpenLink href={`/a/${slug}/law/cases/${c.id}`} />}
        </div>
        {c.treatmentNote && <p className="text-sm">{c.treatmentNote}</p>}
        {c.verified ? (
          <>
            <p className="text-sm">{c.holding}</p>
            {c.rules.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-sm font-medium">What you must do or show</h4>
                <QuotedList items={c.rules} />
              </div>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Its brief hasn&apos;t been verified yet.{slug && " Open the case to read the opinion."}</p>
        )}
      </div>
    </div>
  );
}

/** A model report: each note's words are marked in the text and explained beside it. */
export function WorkedExampleBlock({ block }: { block: BlockOf<"worked_example"> }) {
  const [active, setActive] = useState<string | null>(null);
  const { parts, notes } = useMemo(() => annotate(block.text, block.notes), [block.text, block.notes]);
  return (
    <div className="space-y-4">
      <LessonText text={block.intro} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[3fr_2fr]">
        <div className="rounded-lg border bg-card p-4 text-sm leading-relaxed whitespace-pre-line">
          {parts.map((part, i) =>
            part.note ? (
              <mark
                key={i}
                className={`rounded px-0.5 text-foreground transition-colors ${active === part.note.id ? "bg-amber-300 dark:bg-amber-700" : "bg-amber-100 dark:bg-amber-950"}`}
                onMouseEnter={() => setActive(part.note!.id)}
                onMouseLeave={() => setActive(null)}
              >
                {part.text}
                <sup className="ml-0.5 font-medium">{part.note.number}</sup>
              </mark>
            ) : (
              <span key={i}>{part.text}</span>
            ),
          )}
        </div>
        <ol className="space-y-2 text-sm">
          {notes.map((n) => (
            <li
              key={n.id}
              onMouseEnter={() => setActive(n.id)}
              onMouseLeave={() => setActive(null)}
              className={`flex gap-2 rounded-lg border p-3 transition-colors ${active === n.id ? "border-amber-400 bg-amber-50 dark:bg-amber-950" : ""}`}
            >
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-amber-100 text-xs tabular-nums dark:bg-amber-900">{n.number}</span>
              <span>{n.note}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

export function ProcedureBlock({ block }: { block: BlockOf<"procedure"> }) {
  const { library } = useLesson();
  const procedure = library.procedures[block.procedureId];
  if (!procedure) return <Unavailable what="This procedure" />;
  return (
    <div className="space-y-4">
      <LessonText text={block.note} />
      <div className="space-y-4 rounded-lg border bg-card p-4">
        <h3 className="font-medium">{procedure.title}</h3>
        {procedure.description && <p className="text-sm text-muted-foreground">{procedure.description}</p>}
        <ol className="list-decimal space-y-1.5 pl-5 text-sm">
          {procedure.steps.map((s) => (
            <li key={s.id}>
              {s.text}
              {!s.required && <span className="text-muted-foreground"> (when it applies)</span>}
              {s.note && <span className="block text-xs text-muted-foreground">{s.note}</span>}
            </li>
          ))}
        </ol>
        {procedure.flowchart.trim() && (
          <details>
            <summary className="cursor-pointer text-sm font-medium">Show as a flowchart</summary>
            <MermaidDiagram code={procedure.flowchart} label={`Flowchart: ${procedure.title}`} className="mt-3 rounded-lg border bg-white p-4" fallback={null} />
          </details>
        )}
      </div>
    </div>
  );
}

export function ClipBlock({ block }: { block: BlockOf<"clip"> }) {
  const query = new URLSearchParams({ rel: "0", modestbranding: "1" });
  if (block.start != null) query.set("start", String(block.start));
  if (block.end != null) query.set("end", String(block.end));
  return (
    <div className="space-y-3">
      {block.youtubeId && (
        <div className="aspect-video overflow-hidden rounded-lg border bg-black">
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${block.youtubeId}?${query}`}
            title={block.title || "Video clip"}
            className="size-full"
            allow="encrypted-media; picture-in-picture; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
            loading="lazy"
          />
        </div>
      )}
      <LessonText text={block.caption} />
    </div>
  );
}

/** Shows the filled-in example and lets trainees inspect any explained field. */
export function FormWalkthroughBlock({ block }: { block: BlockOf<"form_walkthrough"> }) {
  const { library } = useLesson();
  const form = library.forms[block.formVersionId];
  const fieldId = useId();
  const [selected, setSelected] = useState("");
  const steps = useMemo(() => [...new Map(block.steps
    .filter((s) => form?.fields.some((f) => f.key === s.fieldKey))
    .map((s) => [s.fieldKey, s])).values()], [block.steps, form]);
  if (!form) return <Unavailable what="This form" />;

  const values: FillValues = {};
  for (const s of steps) {
    const field = form.fields.find((f) => f.key === s.fieldKey);
    values[s.fieldKey] = field?.field_type === "checkbox" ? s.value === "true" : s.value;
  }
  const step = steps.find((s) => s.fieldKey === selected);
  const field = step ? form.fields.find((f) => f.key === step.fieldKey) : null;
  const choice = field?.options.find((o) => o.value === step?.value);
  const shown = field?.field_type === "checkbox" ? (step?.value === "true" ? "Tick it" : "Leave it empty") : choice?.label || step?.value || "Leave it empty";

  return (
    <div className="space-y-4">
      {block.facts.trim() && (
        <details className="rounded-lg border px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">Read the example facts</summary>
          <div className="mt-3"><Facts text={block.facts} /></div>
        </details>
      )}
      <div className="space-y-2 rounded-lg border bg-background p-4">
        <p className="text-sm font-medium">{form.name} completed example</p>
        <label htmlFor={fieldId} className="block text-sm">Explore a field</label>
        <select id={fieldId} value={selected} onChange={(event) => setSelected(event.target.value)} className="w-full max-w-sm rounded-md border bg-background px-3 py-2 text-sm">
          <option value="">Choose a field</option>
          {steps.map((s) => (
            <option key={s.id} value={s.fieldKey}>{form.fields.find((f) => f.key === s.fieldKey)?.label}</option>
          ))}
        </select>
        <div aria-live="polite">
          {step && <div className="space-y-1 text-sm">
            <p>
              <span className="text-muted-foreground">Write: </span>
              <span className="font-medium">{shown}</span>
            </p>
            {step.why && <p>{step.why}</p>}
            {field?.guidance && <p className="text-xs text-muted-foreground">Agency guidance: {field.guidance}</p>}
          </div>}
        </div>
      </div>
      <FormFiller
        pages={form.pages}
        fields={form.fields}
        values={values}
        onChange={() => {}}
        readOnly
        activeKey={step?.fieldKey ?? null}
        onSelect={(key) => { if (steps.some((s) => s.fieldKey === key)) setSelected(key); }}
      />
    </div>
  );
}
