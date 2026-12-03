"use client";

import { useState } from "react";
import { CheckCircle2Icon, CircleDashedIcon, HourglassIcon, XCircleIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { FormFiller, type FieldMark } from "@/components/form-filler/form-filler";
import type { LessonForm } from "@/lib/learn/types";
import { TASK_LABELS, keyOf, type Scenario, type Task, type TaskOf } from "@/lib/scenarios/content";
import { summarize } from "@/lib/scenarios/grade";
import type { ScoreRow, TaskFeedback } from "@/lib/scenarios/types";
import { responseOf, writtenAnswer, type Work } from "@/lib/scenarios/work";

const MARKS = {
  correct: { icon: CheckCircle2Icon, className: "text-emerald-600 dark:text-emerald-400", label: "Right" },
  partial: { icon: CircleDashedIcon, className: "text-amber-600 dark:text-amber-400", label: "Partly right" },
  incorrect: { icon: XCircleIcon, className: "text-destructive", label: "Not right" },
  review: { icon: HourglassIcon, className: "text-muted-foreground", label: "Waiting to be scored" },
} as const;

type Props = {
  scenario: Scenario;
  work: Work;
  scores: ScoreRow[];
  feedback: TaskFeedback;
  /** Forms by version id: the answers' and the ones that were filled in. */
  forms: Record<string, LessonForm>;
};

const points = (n: number) => String(Math.round(Number(n) * 100) / 100);

function Rows({ task, rows, work }: { task: Task; rows: ScoreRow[]; work: Work }) {
  if (!rows.length) return null;
  return (
    <ul className="divide-y rounded-lg border text-sm">
      {rows.map((r) => {
        const mark = MARKS[r.status];
        const written = writtenAnswer(task, r.item, work);
        return (
          <li key={r.item} className="flex items-start gap-3 px-3 py-2.5">
            <mark.icon className={`mt-0.5 size-4 shrink-0 ${mark.className}`} aria-label={mark.label} />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-medium">{r.label}</p>
              {written?.trim() && <p className="border-l-2 pl-3 whitespace-pre-line">{written}</p>}
              {r.note && (
                <p className="whitespace-pre-line text-muted-foreground">
                  {r.status === "review" && "Expected: "}
                  {r.note}
                </p>
              )}
            </div>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {r.status === "review" ? `${points(r.max_score)} to score` : `${points(r.score)} of ${points(r.max_score)}`}
              {r.scored_by === "ai" && <span className="block text-right">by AI</span>}
              {r.scored_by === "reviewer" && <span className="block text-right">by a reviewer</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function ReportResult({ task, scenario, work }: { task: TaskOf<"report">; scenario: Scenario; work: Work }) {
  const { sections } = responseOf(work, task);
  const { model } = keyOf(scenario.keys, task);
  const show = (text: Record<string, string>) =>
    task.sections.map((s) => (
      <div key={s.id}>
        <h4 className="text-xs font-medium text-muted-foreground uppercase">{s.title}</h4>
        <p className="text-sm leading-relaxed whitespace-pre-line">{text[s.id]?.trim() || <span className="text-muted-foreground">Left empty</span>}</p>
      </div>
    ));
  return (
    <div className="space-y-3">
      <section aria-label="The report" className="space-y-4 rounded-lg border p-4">
        {show(sections)}
      </section>
      {Object.values(model).some((m) => m.trim()) && (
        <details className="rounded-lg border p-4">
          <summary className="cursor-pointer text-sm font-medium">One good report</summary>
          <div className="mt-3 space-y-4">{show(model)}</div>
        </details>
      )}
    </div>
  );
}

function FormResult({ form, scenario, task, rows, values }: { form: LessonForm; scenario: Scenario; task: TaskOf<"forms">; rows: ScoreRow[]; values: Record<string, string | boolean> }) {
  const [active, setActive] = useState<string | null>(null);
  const key = keyOf(scenario.keys, task).forms.find((f) => f.formId === form.formId);
  const cellOf = (r: ScoreRow) => r.item.split(":")[2];
  const marks: Record<string, FieldMark> = Object.fromEntries(rows.map((r) => [cellOf(r), r.status]));
  const show = (field: LessonForm["fields"][number], value: string | boolean | undefined) => {
    if (field.field_type === "checkbox") return value === true || value === "true" ? "Ticked" : "Not ticked";
    const text = typeof value === "string" ? value : "";
    return text ? (field.options.find((o) => o.value === text)?.label ?? text) : "Left empty";
  };
  const order: ScoreRow["status"][] = ["incorrect", "partial", "review", "correct"];
  const sorted = [...rows].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.sort_order - b.sort_order);
  return (
    <div className="space-y-3">
      <FormFiller pages={form.pages} fields={form.fields} values={values} onChange={() => {}} readOnly marks={marks} activeKey={active} onSelect={setActive} />
      <ul className="divide-y rounded-lg border text-sm">
        {sorted.map((r) => {
          const field = form.fields.find((f) => f.key === cellOf(r));
          const answer = key?.fields.find((f) => f.fieldKey === cellOf(r));
          const mark = MARKS[r.status];
          if (!field || !answer) return null;
          return (
            <li key={r.item} className={active === field.key ? "bg-amber-50 dark:bg-amber-950" : ""}>
              <button type="button" className="flex w-full items-start gap-3 px-3 py-2.5 text-left" onClick={() => setActive(field.key)}>
                <mark.icon className={`mt-0.5 size-4 shrink-0 ${mark.className}`} aria-label={mark.label} />
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="block font-medium">{field.label}</span>
                  {r.status !== "correct" && (
                    <span className="block text-muted-foreground">
                      Written: {show(field, values[field.key])}
                      <br />
                      Expected: {answer.blank ? "Left empty" : field.field_type === "checkbox" ? show(field, answer.expected[0]) : answer.expected.map((e) => show(field, e)).join(" or ")}
                    </span>
                  )}
                  {r.status !== "correct" && r.note && <span className="block">{r.note}</span>}
                  {r.status !== "correct" && answer.quote && <span className="block text-xs text-muted-foreground">From the facts: &ldquo;{answer.quote}&rdquo;</span>}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {r.status === "review" ? `${points(r.max_score)} to score` : `${points(r.score)} of ${points(r.max_score)}`}
                  {r.scored_by === "ai" && <span className="block text-right">by AI</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function FormsResult({ task, scenario, rows, work, forms }: { task: TaskOf<"forms">; scenario: Scenario; rows: ScoreRow[]; work: Work; forms: Props["forms"] }) {
  const filled = responseOf(work, task).forms;
  // Rows for single cells go with their form. The rest say which forms were right, missing or not needed.
  const overall = rows.filter((r) => r.item.split(":").length < 3);
  return (
    <div className="space-y-4">
      <Rows task={task} rows={overall} work={work} />
      {filled.map((f) => {
        const form = forms[f.versionId];
        const own = rows.filter((r) => r.item.startsWith(`form:${f.formId}:`));
        return form ? (
          <details key={f.versionId} open={filled.length === 1} className="rounded-lg border">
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

/** How handed-in work was scored, task by task, with the answers. */
export function Results({ scenario, work, scores, feedback, forms }: Props) {
  const { tasks: summaries, percent, waiting } = summarize(scenario.content.tasks, scores);
  return (
    <div className="space-y-8">
      <section aria-label="Score" className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border bg-card p-4">
        <p className="text-3xl font-semibold tabular-nums">{percent === null ? "–" : `${Math.round(percent)}%`}</p>
        <p className="min-w-48 flex-1 text-sm text-muted-foreground">
          {waiting > 0 ? `So far. ${waiting === 1 ? "1 thing still has" : `${waiting} things still have`} to be scored by a person.` : "Every part is scored."}
          {scores.some((s) => s.scored_by === "ai") && " AI scored the written parts marked “by AI”. It can be wrong."}
        </p>
      </section>
      {scenario.content.tasks.map((task, i) => {
        const rows = scores.filter((s) => s.task_id === task.id);
        const s = summaries[i];
        const comments = feedback[task.id];
        return (
          <section key={task.id} aria-labelledby={`result-${task.id}`} className="space-y-3">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 id={`result-${task.id}`} className="flex-1 text-lg font-semibold">
                {task.title || TASK_LABELS[task.type]}
              </h2>
              {s.waiting > 0 && <Badge variant="outline">{s.waiting} to score</Badge>}
              <p className="text-sm text-muted-foreground tabular-nums">{rows.length === 0 ? "Nothing to score" : s.percent === null ? "Not scored yet" : `${Math.round(s.percent)}% (${points(s.earned)} of ${points(s.max)} points)`}</p>
            </div>
            {task.type === "report" && <ReportResult task={task} scenario={scenario} work={work} />}
            {task.type === "forms" ? <FormsResult task={task} scenario={scenario} rows={rows} work={work} forms={forms} /> : <Rows task={task} rows={rows} work={work} />}
            {comments && (
              <div className="space-y-1 text-sm">
                <p>
                  <span className="font-medium">Done well: </span>
                  {comments.strength}
                </p>
                <p>
                  <span className="font-medium">To work on next: </span>
                  {comments.next}
                </p>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
