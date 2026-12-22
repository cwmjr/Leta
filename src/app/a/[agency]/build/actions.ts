"use server";

import { revalidatePath } from "next/cache";
import { isAiConfigured } from "@/lib/ai/gateway";
import type { PublishState } from "@/lib/compliance/gate";
import { isUuid, listLessons } from "@/lib/learn/store";
import { REPORT_TEMPLATES } from "@/lib/scenarios/report-templates";
import { writeReportType } from "@/lib/scenarios/write";
import { createClient } from "@/lib/supabase/server";
import { requireBuilder, requireMembership } from "@/lib/tenant/guards";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage } from "@/lib/validation";
import { publishScenario } from "../studio/scenarios/actions";

/**
 * Sets up one of the common report types for the agency: its sections and what it's scored on, worked out by AI from
 * the agency's report manual and policy when there are any to read, or else as the ready-made template has them.
 * One that's already there is left alone.
 */
export async function buildReportType(slug: string, templateId: string): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const template = REPORT_TEMPLATES.find((t) => t.id === templateId && t.id !== "plain");
  if (!template) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const [{ data: existing }, { count: documents }] = await Promise.all([
    supabase.from("report_types").select("id").eq("agency_id", agency.id).ilike("name", template.name).is("archived_at", null).limit(1),
    supabase.from("standards_documents").select("id", { count: "exact", head: true }).eq("agency_id", agency.id).eq("ingest_status", "ready"),
  ]);
  if (existing?.length) return { ok: true, message: `The ${template.name.toLowerCase()} was already set up.` };

  let made = { description: template.description, sections: template.sections, criteria: template.criteria };
  let from = "the ready-made template";
  if (isAiConfigured() && documents) {
    try {
      const written = await writeReportType({ supabase, agency, userId: user.id }, template.name, template.description);
      made = { description: written.description || template.description, sections: written.sections, criteria: written.criteria };
      from = "your manual";
    } catch (error) {
      // The template still works; the admin can have AI try again from the report type's page.
      console.error(`Elassan couldn't set up the ${template.name}`, error);
    }
  }
  const { error } = await supabase.from("report_types").insert({ agency_id: agency.id, name: template.name, ...made, created_by: user.id });
  if (error) return { ok: false, message: dbErrorMessage(error, `Couldn't set up the ${template.name.toLowerCase()}.`) };
  revalidatePath(`/a/${slug}`, "layout");
  return { ok: true, message: `Set up the ${template.name.toLowerCase()} from ${from}.` };
}

/** A topic's lessons and the tests made for it, in order, for writing and publishing them one after another. */
export async function topicParts(slug: string, moduleId: string): Promise<{ lessons: { id: string; title: string }[]; tests: { id: string; title: string }[] }> {
  const { agency } = await requireBuilder(slug);
  if (!isUuid(moduleId)) return { lessons: [], tests: [] };
  const supabase = await createClient();
  const [lessons, { data: tests }] = await Promise.all([
    listLessons(agency.id, moduleId),
    supabase.from("scenarios").select("id, title").eq("agency_id", agency.id).eq("module_id", moduleId).is("archived_at", null).order("created_at"),
  ]);
  return { lessons: lessons.filter((l) => !l.archived_at).map((l) => ({ id: l.id, title: l.title })), tests: (tests ?? []) as { id: string; title: string }[] };
}

/**
 * Publishes a test's draft by the test, for publishing a topic's lessons and test together. The same checks apply as
 * on the test's own page, including a person's decision about a serious finding, which only that page can take.
 */
export async function publishTestDraft(slug: string, scenarioId: string): Promise<PublishState> {
  const { agency } = await requireBuilder(slug);
  if (!isUuid(scenarioId)) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { data } = await supabase.from("scenario_versions").select("id").eq("agency_id", agency.id).eq("scenario_id", scenarioId).eq("status", "draft").maybeSingle();
  if (!data) return { ok: false, message: "It has no draft to publish. Reload the page." };
  return publishScenario(slug, data.id as string);
}
