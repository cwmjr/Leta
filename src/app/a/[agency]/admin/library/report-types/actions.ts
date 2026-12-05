"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { aiErrorMessage } from "@/lib/ai/gateway";
import { isUuid } from "@/lib/learn/store";
import { LessonWriterError } from "@/lib/learn/write";
import { reportCriterion, reportSection, type ReportCriterion, type ReportSection } from "@/lib/scenarios/content";
import { REPORT_TEMPLATES } from "@/lib/scenarios/report-templates";
import { writeReportType } from "@/lib/scenarios/write";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage, invalid } from "@/lib/validation";

const RELOAD: ActionState = { ok: false, message: "Reload the page and try again." };
const refresh = (slug: string) => revalidatePath(`/a/${slug}`, "layout");
const name = z.string().trim().min(1, "Name the report.").max(120);

export async function createReportType(slug: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const template = REPORT_TEMPLATES.find((t) => t.id === formData.get("template")) ?? REPORT_TEMPLATES[0];
  // Without a name of its own it's called what it starts from.
  const parsed = z.object({ name }).safeParse({ name: String(formData.get("name") ?? "").trim() || (template.id === "plain" ? "" : template.name) });
  if (!parsed.success) return invalid(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase.from("report_types").insert({ agency_id: agency.id, name: parsed.data.name, description: template.description, sections: template.sections, criteria: template.criteria, created_by: user.id }).select("id").single();
  if (error || !data) return { ok: false, message: dbErrorMessage(error, "Couldn't add the report type.") };
  refresh(slug);
  redirect(`/a/${slug}/admin/library/report-types/${data.id}`);
}

const input = z.object({
  name,
  description: z.string().trim().max(2_000),
  sections: z.array(reportSection.extend({ title: z.string().trim().min(1, "Every section needs a name.").max(120) })).min(1, "Add at least one section.").max(20),
  criteria: z.array(reportCriterion.extend({ title: z.string().trim().min(1, "Everything it's graded on needs a name.").max(160) })).min(1, "Add at least one thing it's graded on.").max(20),
});
export type ReportTypeInput = z.input<typeof input>;

export async function saveReportType(slug: string, id: string, value: ReportTypeInput): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const parsed = input.safeParse(value);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  if (!isUuid(id)) return RELOAD;
  const supabase = await createClient();
  const { data, error } = await supabase.from("report_types").update(parsed.data).eq("id", id).eq("agency_id", agency.id).select("id");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't save the report type.") };
  refresh(slug);
  return { ok: true, message: "Saved. Scenarios that already use it keep their own copy." };
}

export async function setReportTypeArchived(slug: string, id: string, archived: boolean): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  if (!isUuid(id)) return RELOAD;
  const supabase = await createClient();
  const { data, error } = await supabase.from("report_types").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id).eq("agency_id", agency.id).select("id");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't change the report type.") };
  refresh(slug);
  return { ok: true, message: archived ? "Archived. New scenarios can't use it." : "Restored." };
}

export async function deleteReportType(slug: string, id: string): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  if (!isUuid(id)) return RELOAD;
  const supabase = await createClient();
  const { data, error } = await supabase.from("report_types").delete().eq("id", id).eq("agency_id", agency.id).select("id");
  if (error || !data?.length) return { ok: false, message: dbErrorMessage(error, "Couldn't delete the report type.") };
  refresh(slug);
  redirect(`/a/${slug}/admin/library/report-types`);
}

export type ReportTypeDraft = ActionState & { description?: string; sections?: ReportSection[]; criteria?: ReportCriterion[]; gaps?: string[] };

/** Works out sections and criteria from the agency's report manual and policy. Nothing is saved until the admin does. */
export async function draftReportType(slug: string, value: { name: string; description: string }): Promise<ReportTypeDraft> {
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const parsed = z.object({ name, description: z.string().trim().max(2_000) }).safeParse(value);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  try {
    return { ok: true, ...(await writeReportType({ supabase: await createClient(), agency, userId: user.id }, parsed.data.name, parsed.data.description)) };
  } catch (error) {
    return { ok: false, message: error instanceof LessonWriterError ? error.message : aiErrorMessage(error, "The AI couldn't finish that. Try again.") };
  }
}
