import { CheckCircle2Icon, Loader2Icon, TriangleAlertIcon } from "lucide-react";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { EditDocumentDialog } from "@/app/a/[agency]/admin/library/documents/edit-document";
import type { SetUpState } from "@/app/a/[agency]/admin/library/proposal-actions";
import type { SetUpProgress } from "@/lib/library/propose";
import { SetUpFrom } from "./set-up";
import { describeDetails } from "@/lib/library/document-details";
import type { StandardsDocument } from "@/lib/library/types";
import type { ActionState } from "@/lib/types";

export type ListedDocument = Pick<StandardsDocument, "id" | "title" | "version_label" | "effective_on" | "revised_on" | "ingest_status">;
export const LISTED_DOCUMENT = "id, title, version_label, effective_on, revised_on, ingest_status";

type Props = {
  /** Shows how far AI got with setting up the library from each, and carries on. */
  setUp?: { progress: Record<string, SetUpProgress>; next: (id: string) => Promise<SetUpState> };
  documents: ListedDocument[];
  edit: (id: string, prev: ActionState, formData: FormData) => Promise<ActionState>;
  remove: (id: string) => Promise<ActionState>;
  /** What goes with a document, and what stays. */
  removing: string;
  empty: string;
};

/** Uploaded documents, each with whether it's been read and what was read from it, to correct or take out. */
export function DocumentList({ documents, setUp, edit, remove, removing, empty }: Props) {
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
          <div className="min-w-0 flex-1 wrap-anywhere">
            <p className="font-medium">{d.title}</p>
            {d.ingest_status === "ready" && <p className="text-xs text-muted-foreground">{describeDetails(d) || "No version or dates found in it."}</p>}
            {setUp && d.ingest_status === "ready" && !setUp.progress[d.id]?.finished && <SetUpFrom id={d.id} title={d.title} progress={setUp.progress[d.id]} next={setUp.next} />}
          </div>
          {d.ingest_status === "failed" && <span className="text-xs text-destructive">Couldn&apos;t be read. Remove it and upload it again.</span>}
          {d.ingest_status === "ready" && <EditDocumentDialog document={d} action={edit} />}
          <ConfirmActionButton label={`Remove ${d.title}`} confirm={`Remove "${d.title}"? Lessons and the tutor stop using it. ${removing}`} action={remove.bind(null, d.id)} />
        </li>
      ))}
    </ul>
  );
}
