"use client";

import { SparklesIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/forms/form-message";
import type { LessonForm } from "@/lib/learn/types";
import { TASK_LABELS, keyOf, type Scenario, type Task, type TaskOf } from "@/lib/scenarios/content";
import { summarize } from "@/lib/scenarios/grade";
import type { ScoreRow, TaskFeedback } from "@/lib/scenarios/types";
import { responseOf, type Work } from "@/lib/scenarios/work";
import { titleCase } from "@/lib/title-case";
import { CommentList, CommentOn, CommentedText, useSaving } from "./comments";
import { FormsResult } from "./form-result";
import { useReview } from "./review-context";
import { ScoreRows, points } from "./scores";

type Props = {
  scenario: Scenario;
  work: Work;
  scores: ScoreRow[];
  /** AI's comments on a whole task, when it did the scoring. */
  feedback: TaskFeedback;
  /** Forms by version id: the answers' and the ones that were filled in. */
  forms: Record<string, LessonForm>;
  /** The total is shown elsewhere. */
  hideTotal?: boolean;
};

function ReportResult({ task, scenario, work }: { task: TaskOf<"report">; scenario: Scenario; work: Work }) {
  const { sections } = responseOf(work, task);
  const { model } = keyOf(scenario.keys, task);
  return (
    <div className="space-y-3">
      <section aria-label="The report" className="space-y-5 rounded-lg border p-4 text-sm">
        {task.sections.map((s) => (
          <div key={s.id} className="space-y-1">
            <h3 className="text-xs font-medium text-muted-foreground uppercase">{s.title}</h3>
            <CommentedText task={task} target={`section:${s.id}`} text={sections[s.id] ?? ""} />
            <CommentOn taskId={task.id} target={`section:${s.id}`}>
              Comment on this section
            </CommentOn>
          </div>
        ))}
      </section>
      {Object.values(model).some((m) => m.trim()) && (
        <details className="rounded-lg border p-4">
          <summary className="cursor-pointer text-sm font-medium">Example Report</summary>
          <div className="mt-3 space-y-4 text-sm">
            {task.sections.map((s) => (
              <div key={s.id}>
                <h3 className="text-xs font-medium text-muted-foreground uppercase">{s.title}</h3>
                <p className="leading-relaxed whitespace-pre-line">{model[s.id]?.trim() || <span className="text-muted-foreground">Left empty</span>}</p>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

/** Takes everything AI suggests for a task, for when the reviewer agrees with all of it. */
function AcceptAll({ task, rows }: { task: Task; rows: ScoreRow[] }) {
  const { desk } = useReview();
  const { state, pending, run } = useSaving();
  const count = rows.filter((r) => r.status === "review" && r.suggested_score !== null).length;
  if (!desk || count < 2) return null;
  return (
    <div className="space-y-2">
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => run(() => desk.accept(task.id))}>
        <SparklesIcon aria-hidden />
        Accept all {count} suggested scores
      </Button>
      {!state.ok && <FormMessage state={state} />}
    </div>
  );
}

/** How handed-in work was scored, task by task, with the answers and any comments. */
export function Results({ scenario, work, scores, feedback, forms, hideTotal = false }: Props) {
  const { comments } = useReview();
  const { tasks: summaries, percent, waiting } = summarize(scenario.content.tasks, scores);
  return (
    <div className="space-y-8">
      {!hideTotal && (
        <section aria-label="Score" className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border bg-card p-4">
          <p className="text-3xl font-semibold tabular-nums">{percent === null ? "–" : `${Math.round(percent)}%`}</p>
          <p className="min-w-48 flex-1 text-sm text-muted-foreground">
            {waiting > 0 ? `So far. ${waiting === 1 ? "1 thing still has" : `${waiting} things still have`} to be scored by a person.` : "Every part is scored."}
            {scores.some((s) => s.scored_by === "ai") && " The written parts marked “automatic” were scored automatically, which can be wrong."}
          </p>
        </section>
      )}
      {scenario.content.tasks.map((task, i) => {
        const rows = scores.filter((s) => s.task_id === task.id);
        const s = summaries[i];
        const said = feedback[task.id];
        // Comments that have no place of their own: about the whole task, or a cell that isn't scored.
        const placed = new Set([...rows.map((r) => r.item), ...(task.type === "report" ? task.sections.map((x) => `section:${x.id}`) : [])]);
        const loose = comments.filter((c) => c.task_id === task.id && !placed.has(c.target));
        const cell = (target: string) => {
          const [kind, formId, key] = target.split(":");
          const form = kind === "form" ? Object.values(forms).find((f) => f.formId === formId) : undefined;
          return [form?.name, form?.fields.find((f) => f.key === key)?.label].filter(Boolean).join(": ");
        };
        return (
          <section key={task.id} aria-labelledby={`result-${task.id}`} className="space-y-3">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 id={`result-${task.id}`} className="flex-1 text-lg font-semibold">
                {task.title || titleCase(TASK_LABELS[task.type])}
              </h2>
              {s.waiting > 0 && <Badge variant="outline">{s.waiting} to score</Badge>}
              <p className="text-sm text-muted-foreground tabular-nums">{rows.length === 0 ? "Nothing to score" : s.percent === null ? "Not scored yet" : `${Math.round(s.percent)}% (${points(s.earned)} of ${points(s.max)} points)`}</p>
            </div>
            {task.type === "report" && <ReportResult task={task} scenario={scenario} work={work} />}
            <AcceptAll task={task} rows={rows} />
            {task.type === "forms" ? <FormsResult task={task} scenario={scenario} rows={rows} work={work} forms={forms} /> : <ScoreRows task={task} rows={rows} work={work} />}
            <CommentList comments={loose} labelOf={(c) => cell(c.target)} />
            <CommentOn taskId={task.id} target="">
              Comment on all of this
            </CommentOn>
            {said && (
              <div className="space-y-1 text-sm">
                <p>
                  <span className="font-medium">Done well: </span>
                  {said.strength}
                </p>
                <p>
                  <span className="font-medium">To work on next: </span>
                  {said.next}
                </p>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
