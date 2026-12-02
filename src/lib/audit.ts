import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

type AuditEvent = {
  agencyId: string | null;
  actorId: string;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
};

/** Records a security-relevant action. Failures are logged but never block the action. */
export async function recordAudit(event: AuditEvent) {
  const admin = createAdminClient();
  const { error } = await admin.from("audit_events").insert({
    agency_id: event.agencyId,
    actor_id: event.actorId,
    action: event.action,
    target_type: event.targetType ?? null,
    target_id: event.targetId ?? null,
    details: event.details ?? {},
  });
  if (error) console.error("audit_events insert failed", error.message);
}
