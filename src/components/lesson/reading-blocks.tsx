"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AlertTriangleIcon, ChevronLeftIcon, ChevronRightIcon, ExternalLinkIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  return (
    <p className="flex items-start gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
      <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      {what} isn&apos;t in your agency&apos;s library any more.
    </p>
  );
}

/** The situation an exercise is based on. */
export function Facts({ text }: { text: string }) {
  if (!text.trim()) return null;
  return (
    <section aria-label="Facts" className="rounded-lg border bg-muted/40 p-4">
      <h4 className="mb-2 text-xs font-medium text-muted-foreground uppercase">Facts</h4>
      <p className="text-sm leading-relaxed whitespace-pre-line">{text}</p>
    </section>
  );
}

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
            <h4 className="flex-1 font-medium">
              {law.citation} {law.heading}
            </h4>
            {law.removed && <Badge variant="destructive">No longer in the code</Badge>}
            <Link href={`/a/${slug}/law/sections/${law.id}`} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:underline">
              Open <ExternalLinkIcon className="size-3" aria-hidden />
            </Link>
          </div>
          {law.elements.length > 0 && (
            <div className="space-y-2">
              <h5 className="text-sm font-medium">What you must be able to show</h5>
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
          <h4 className="flex-1 font-medium">
            {c.name} <span className="text-sm font-normal text-muted-foreground">{[c.citation, c.court].filter(Boolean).join(" · ")}</span>
          </h4>
          <TreatmentBadge treatment={c.treatment} />
          <Link href={`/a/${slug}/law/cases/${c.id}`} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:underline">
            Open <ExternalLinkIcon className="size-3" aria-hidden />
          </Link>
        </div>
        {c.treatmentNote && <p className="text-sm">{c.treatmentNote}</p>}
        {c.verified ? (
          <>
            <p className="text-sm">{c.holding}</p>
            {c.rules.length > 0 && (
              <div className="space-y-2">
                <h5 className="text-sm font-medium">What you must do or show</h5>
                <QuotedList items={c.rules} />
              </div>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Its brief hasn&apos;t been verified yet. Open the case to read the opinion.</p>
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
        <h4 className="font-medium">{procedure.title}</h4>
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

/** Fills in the agency's own form one cell at a time, saying what goes in each and why. */
export function FormWalkthroughBlock({ block }: { block: BlockOf<"form_walkthrough"> }) {
  const { library } = useLesson();
  const form = library.forms[block.formVersionId];
  // The step being explained; 0 is the empty form.
  const [at, setAt] = useState(0);
  const steps = useMemo(() => block.steps.filter((s) => form?.fields.some((f) => f.key === s.fieldKey)), [block.steps, form]);
  if (!form) return <Unavailable what="This form" />;

  const values: FillValues = {};
  for (const s of steps.slice(0, at)) {
    const field = form.fields.find((f) => f.key === s.fieldKey);
    values[s.fieldKey] = field?.field_type === "checkbox" ? s.value === "true" : s.value;
  }
  const step = at > 0 ? steps[at - 1] : null;
  const field = step ? form.fields.find((f) => f.key === step.fieldKey) : null;
  const choice = field?.options.find((o) => o.value === step?.value);
  const shown = field?.field_type === "checkbox" ? (step?.value === "true" ? "Tick it" : "Leave it empty") : choice?.label || step?.value || "Leave it empty";

  return (
    <div className="space-y-4">
      <Facts text={block.facts} />
      <div className="sticky top-26 z-10 space-y-3 rounded-lg border bg-background p-4 shadow-sm xl:top-16" aria-live="polite">
        <div className="flex items-center gap-2">
          <p className="flex-1 text-sm font-medium">{step ? `${at} of ${steps.length}: ${field?.label}` : `${form.name}, filled in step by step`}</p>
          <Button type="button" variant="outline" size="sm" disabled={at === 0} onClick={() => setAt(at - 1)}>
            <ChevronLeftIcon aria-hidden />
            Back
          </Button>
          <Button type="button" size="sm" disabled={at >= steps.length} onClick={() => setAt(at + 1)}>
            {at === 0 ? "Start" : "Next"}
            <ChevronRightIcon aria-hidden />
          </Button>
        </div>
        {step && (
          <div className="space-y-1 text-sm">
            <p>
              <span className="text-muted-foreground">Write: </span>
              <span className="font-medium">{shown}</span>
            </p>
            {step.why && <p>{step.why}</p>}
            {field?.guidance && <p className="text-xs text-muted-foreground">Agency guidance: {field.guidance}</p>}
          </div>
        )}
      </div>
      <FormFiller
        pages={form.pages}
        fields={form.fields}
        values={values}
        onChange={() => {}}
        readOnly
        activeKey={step?.fieldKey ?? null}
        onSelect={(key) => {
          const i = steps.findIndex((s) => s.fieldKey === key);
          if (i >= 0) setAt(i + 1);
        }}
      />
    </div>
  );
}
