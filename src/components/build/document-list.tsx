import { CheckCircle2Icon, Loader2Icon, TriangleAlertIcon } from "lucide-react";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import type { IngestStatus } from "@/lib/library/types";
import type { ActionState } from "@/lib/types";

export type ListedDocument = { id: string; title: string; ingest_status: IngestStatus };

/** Uploaded documents, each with whether it's been read, and a way to take it out. */
export function DocumentList({ documents, remove, removing, empty }: { documents: ListedDocument[]; remove: (id: string) => Promise<ActionState>; /** What goes with a document, and what stays. */ removing: string; empty: string }) {
  if (!documents.length) return <p className="rounded-lg border border-dashed px-4 py-5 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y rounded-lg border">
      {documents.map((d) => (
        <li key={d.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
          {d.ingest_status === "ready" ? (
            <CheckCircle2Icon className="size-4 shrink-0 text-done" aria-label="Read" />
          ) : d.ingest_status === "failed" ? (
            <TriangleAlertIcon className="size-4 shrink-0 text-destructive" aria-label="Couldn't be read" />
          ) : (
            <Loader2Icon className="size-4 shrink-0 animate-spin text-muted-foreground" aria-label="Being read" />
          )}
          <span className="min-w-0 flex-1 truncate font-medium">{d.title}</span>
          {d.ingest_status === "failed" && <span className="text-xs text-destructive">Couldn&apos;t be read. Remove it and upload it again.</span>}
          <ConfirmActionButton label={`Remove ${d.title}`} confirm={`Remove "${d.title}"? Lessons and the tutor stop using it. ${removing}`} action={remove.bind(null, d.id)} />
        </li>
      ))}
    </ul>
  );
}
