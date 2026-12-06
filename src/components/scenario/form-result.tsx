"use client";

import { useState } from "react";
import { DownloadIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { FormFiller, type FieldMark } from "@/components/form-filler/form-filler";
import { GRADING_METHOD_LABELS } from "@/lib/library/types";
import type { LessonForm } from "@/lib/learn/types";
import { keyOf, type Scenario, type TaskOf } from "@/lib/scenarios/content";
import type { ScoreRow } from "@/lib/scenarios/types";
import { responseOf, type Work } from "@/lib/scenarios/work";
import { cn } from "@/lib/utils";
import { CommentList, CommentOn } from "./comments";
import { useReview } from "./review-context";
import { MARKS, Points, ScoreControls, ScoreRows } from "./scores";

type Values = Record<string, string | boolean>;
type Field = LessonForm["fields"][number];

function showValue(field: Field, value: string | boolean | undefined): string {
  if (field.field_type === "checkbox") return value === true || value === "true" ? "Ticked" : "Not ticked";
  const text = typeof value === "string" ? value : "";
  return text ? (field.options.find((o) => o.value === text)?.label ?? text) : "Left empty";
}

const WORST_FIRST: ScoreRow["status"][] = ["review", "incorrect", "partial", "correct"];

/** One filled-in form, with a list of its cells. Choosing a cell on the form opens it in the list. */
function FormResult({ form, scenario, task, rows, values }: { form: LessonForm; scenario: Scenario; task: TaskOf<"forms">; rows: ScoreRow[]; values: Values }) {
  const { desk, comments, previous, pdf } = useReview();
  const [active, setActive] = useState<string | null>(null);
  const key = keyOf(scenario.keys, task).forms.find((f) => f.formId === form.formId);
  const cellOf = (r: ScoreRow) => r.item.split(":")[2];
  const marks: Record<string, FieldMark> = Object.fromEntries(rows.map((r) => [cellOf(r), r.status]));
  const before = previous && responseOf(previous.work, task).forms.find((f) => f.formId === form.formId)?.values;
  const sorted = [...rows].sort((a, b) => WORST_FIRST.indexOf(a.status) - WORST_FIRST.indexOf(b.status) || a.sort_order - b.sort_order);
  const choose = (cell: string) => {
    setActive(cell);
    document.getElementById(`cell-${form.versionId}-${cell}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  return (
    <div className="space-y-3">
      {pdf && (
        <a href={`${pdf.base}${form.versionId}${pdf.query}`} download className={buttonVariants({ variant: "outline", size: "sm" })}>
          <DownloadIcon aria-hidden />
          Download as PDF
        </a>
      )}
      <FormFiller pages={form.pages} fields={form.fields} values={values} onChange={() => {}} readOnly marks={marks} activeKey={active} onSelect={choose} />
      <ul className="divide-y rounded-lg border text-sm">
        {sorted.map((r) => {
          const field = form.fields.find((f) => f.key === cellOf(r));
          const answer = key?.fields.find((f) => f.fieldKey === cellOf(r));
          if (!field || !answer) return null;
          const mark = MARKS[r.status];
          const own = comments.filter((c) => c.task_id === task.id && c.target === r.item);
          // What went well is folded up, unless there's something to say about it.
          const open = active === field.key || r.status !== "correct" || r.scored_by === "reviewer" || own.length > 0;
          const changed = before && showValue(field, before[field.key]) !== showValue(field, values[field.key]);
          return (
            <li key={r.item} id={`cell-${form.versionId}-${field.key}`} data-waiting={r.status === "review" || undefined} className={cn("scroll-mt-32 px-3 py-2.5", active === field.key && "bg-amber-50 dark:bg-amber-950")}>
              <button type="button" className="flex w-full items-start gap-3 text-left" aria-expanded={open} onClick={() => setActive(active === field.key ? null : field.key)}>
                <mark.icon className={`mt-0.5 size-4 shrink-0 ${mark.className}`} aria-label={mark.label} />
                <span className="min-w-0 flex-1 font-medium">{field.label}</span>
                <Points row={r} />
              </button>
              {open && (
                <div className="space-y-2 pt-1 pl-7">
                  <p className="text-muted-foreground">
                    Written: <span className="text-foreground">{showValue(field, values[field.key])}</span>
                    {changed && <> (was: {showValue(field, before[field.key])})</>}
                    <br />
                    Expected: {answer.blank ? "Left empty" : field.field_type === "checkbox" ? showValue(field, answer.expected[0]) : answer.expected.map((e) => showValue(field, e)).join(" or ")}
                    {desk && <span className="text-xs"> · {GRADING_METHOD_LABELS[field.grading_method]}</span>}
                  </p>
                  {r.note && (r.status !== "correct" || r.scored_by !== "auto") && <p className="whitespace-pre-line">{r.note}</p>}
                  {answer.quote && <p className="text-xs text-muted-foreground">From the facts: &ldquo;{answer.quote}&rdquo;</p>}
                  <CommentList comments={own} />
                  <ScoreControls row={r}>
                    <CommentOn taskId={task.id} target={r.item} category="forms">
                      Comment
                    </CommentOn>
                  </ScoreControls>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function FormsResult({ task, scenario, rows, work, forms }: { task: TaskOf<"forms">; scenario: Scenario; rows: ScoreRow[]; work: Work; forms: Record<string, LessonForm> }) {
  const response = responseOf(work, task);
  const filled = response.forms;
  // Rows for single cells go with their form. The rest say which forms were right, missing or not needed.
  const overall = rows.filter((r) => r.item.split(":").length < 3);
  return (
    <div className="space-y-4">
      {filled.length === 0 && <p className="text-sm">{response.noFormsNeeded ? "Answered that no form is needed." : "No form filled in."}</p>}
      <ScoreRows task={task} rows={overall} work={work} />
      {filled.map((f) => {
        const form = forms[f.versionId];
        const own = rows.filter((r) => r.item.startsWith(`form:${f.formId}:`));
        return form ? (
          <details key={f.versionId} open={filled.length === 1 || own.some((r) => r.status === "review")} className="rounded-lg border">
            <summary className="cursor-pointer px-3 py-2.5 text-sm font-medium">{form.name}</summary>
            <div className="border-t p-3">
              <FormResult form={form} scenario={scenario} task={task} rows={own} values={f.values} />
            </div>
          </details>
        ) : null;
      })}
    </div>
  );
}
