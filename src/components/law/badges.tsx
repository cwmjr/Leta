import { AlertTriangleIcon, CheckIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { IngestStatus } from "@/lib/library/types";
import { TREATMENT_LABELS, type CaseTreatment, type ReviewStatus } from "@/lib/law/types";

export function TreatmentBadge({ treatment }: { treatment: CaseTreatment }) {
  if (treatment === "good_law") return <Badge variant="outline">{TREATMENT_LABELS.good_law}</Badge>;
  if (treatment === "unknown") return <Badge variant="secondary">Treatment not checked</Badge>;
  return (
    <Badge variant="destructive">
      <AlertTriangleIcon aria-hidden />
      {TREATMENT_LABELS[treatment]}
    </Badge>
  );
}

export function ReviewBadge({ status, what }: { status: ReviewStatus; what: string }) {
  if (status === "verified") {
    return (
      <Badge variant="outline">
        <CheckIcon aria-hidden />
        {what} verified
      </Badge>
    );
  }
  return <Badge variant="secondary">{status === "draft" ? `${what} to review` : `No ${what.toLowerCase()} yet`}</Badge>;
}

export function ReadBadge({ status, ready }: { status: IngestStatus; ready: string }) {
  if (status === "ready") return <Badge variant="outline">{ready}</Badge>;
  if (status === "processing") return <Badge variant="secondary">Reading…</Badge>;
  if (status === "failed") return <Badge variant="destructive">Couldn&apos;t read</Badge>;
  return <Badge variant="secondary">Not read yet</Badge>;
}

/** A problem (failed) or a caution (ready, but for example without search by meaning). */
export function ReadNote({ status, message }: { status: IngestStatus; message: string | null }) {
  if (!message || (status !== "failed" && status !== "ready")) return null;
  return (
    <p className={`flex items-start gap-1 text-xs ${status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>
      <AlertTriangleIcon className="mt-px size-3.5 shrink-0" aria-hidden />
      {message}
    </p>
  );
}
