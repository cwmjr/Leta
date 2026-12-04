import { Badge } from "@/components/ui/badge";
import type { CheckOverview } from "@/lib/compliance/types";

/** What most needs attention about a lesson's or scenario's checks, if anything does. */
export function CheckBadge({ checks }: { checks: CheckOverview[] }) {
  const serious = Math.max(0, ...checks.map((c) => c.high));
  if (serious > 0) {
    return (
      <Badge variant="destructive">
        {serious} serious {serious === 1 ? "finding" : "findings"}
      </Badge>
    );
  }
  // What trainees see now counts. A draft is checked when it's published.
  const live = checks.find((c) => c.version_status === "published");
  if (live?.outdated_by) return <Badge variant="outline">A source changed</Badge>;
  if (live && !live.check_id) return <Badge variant="outline">Not checked</Badge>;
  return null;
}
