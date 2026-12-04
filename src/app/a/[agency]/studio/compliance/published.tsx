import { PublishedCompliance } from "@/components/studio/compliance";
import { isAiConfigured } from "@/lib/ai/gateway";
import type { CheckTarget } from "@/lib/compliance/check";
import { getContentCheck } from "@/lib/compliance/store";
import { peopleNames } from "@/lib/scenarios/store";
import { createClient } from "@/lib/supabase/server";
import { checkContent, decideFinding } from "./actions";

/** The check of what trainees see now, and why it was published if something was open. */
export async function PublishedCheck({ slug, agencyId, target, canPublish }: { slug: string; agencyId: string; target: CheckTarget; canPublish: boolean }) {
  const supabase = await createClient();
  const [check, { data: keys }, { data: version }] = await Promise.all([
    getContentCheck(agencyId, target),
    supabase.from(target.kind === "lesson" ? "lesson_keys" : "scenario_keys").select("publish_note").eq("agency_id", agencyId).eq("version_id", target.versionId).maybeSingle(),
    supabase.from(target.kind === "lesson" ? "lesson_versions" : "scenario_versions").select("published_by").eq("agency_id", agencyId).eq("id", target.versionId).maybeSingle(),
  ]);
  const people = Object.fromEntries(await peopleNames([version?.published_by ?? null, ...(check.check?.findings ?? []).map((f) => f.resolved_by)]));
  return (
    <PublishedCompliance
      key={check.check?.id ?? "none"}
      initial={check}
      canDecide={canPublish}
      people={people}
      reason={keys?.publish_note ? { note: keys.publish_note, by: people[version?.published_by ?? ""] ?? "" } : undefined}
      actions={{ decide: decideFinding.bind(null, slug), ...(isAiConfigured() && { check: checkContent.bind(null, slug, target) }) }}
    />
  );
}
