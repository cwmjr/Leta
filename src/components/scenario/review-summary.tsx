import Link from "next/link";
import { CheckCircle2Icon, GraduationCapIcon } from "lucide-react";

type Lesson = { lesson_id: string; title: string; module: string; reason: string; done?: boolean };

/** Lessons to go back to, with why. */
export function LessonsToRevisit({ slug, lessons, title = "Go back to these lessons" }: { slug: string; lessons: Lesson[]; title?: string }) {
  if (!lessons.length) return null;
  return (
    <section aria-label={title} className="space-y-2">
      <h2 className="flex items-center gap-2 font-medium">
        <GraduationCapIcon className="size-4" aria-hidden />
        {title}
      </h2>
      <ul className="divide-y rounded-lg border bg-card text-sm">
        {lessons.map((l) => (
          <li key={l.lesson_id} className="flex items-start gap-3 px-3 py-2">
            <div className="min-w-0 flex-1">
              <Link href={`/a/${slug}/learn/lessons/${l.lesson_id}`} className="font-medium hover:underline">
                {l.title}
              </Link>
              <p className="text-xs text-muted-foreground">{[l.module, l.reason].filter(Boolean).join(" · ")}</p>
            </div>
            {l.done && (
              <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                <CheckCircle2Icon className="size-3.5 text-emerald-600" aria-hidden />
                Finished before
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the reviewer said about the work as a whole. */
export function ReviewSummary({ summary, by, children }: { summary: string; by: string | null; children?: React.ReactNode }) {
  if (!summary.trim() && !children) return null;
  return (
    <section aria-label="From your reviewer" className="space-y-4 rounded-xl border bg-muted/40 p-4">
      {summary.trim() && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">{by ?? "Your reviewer"}</p>
          <p className="leading-relaxed whitespace-pre-line">{summary}</p>
        </div>
      )}
      {children}
    </section>
  );
}
