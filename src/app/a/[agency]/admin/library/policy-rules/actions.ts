"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/types";
import { dbErrorMessage, invalid } from "@/lib/validation";

const ids = z.array(z.uuid()).max(200);
const schema = z.object({
  name: z.string().trim().min(1, "Name the rule.").max(160),
  description: z.string().trim().max(2000),
  sourceDocumentId: z.uuid().nullable(),
  sourceQuote: z.string().trim().max(4000),
  active: z.boolean(),
  categoryIds: ids,
  eventTagIds: ids,
  formIds: ids,
  procedureIds: ids,
});
export type RuleInput = z.input<typeof schema>;

const path = (slug: string) => `/a/${slug}/admin/library/policy-rules`;

export async function saveRule(slug: string, ruleId: string | null, input: RuleInput): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const parsed = schema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  const r = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_policy_rule", {
    p_agency_id: agency.id,
    p_rule_id: ruleId,
    p_name: r.name,
    p_description: r.description,
    p_source_document_id: r.sourceDocumentId,
    p_source_quote: r.sourceQuote,
    p_active: r.active,
    p_category_ids: r.categoryIds,
    p_event_tag_ids: r.eventTagIds,
    p_form_ids: r.formIds,
    p_procedure_ids: r.procedureIds,
  });
  if (error) {
    return { ok: false, message: error.code === "23505" ? "A rule with that name already exists." : dbErrorMessage(error, "Couldn't save the rule.") };
  }
  revalidatePath(path(slug));
  return { ok: true, message: ruleId ? "Rule saved." : `Added "${r.name}".` };
}

export async function setRuleActive(slug: string, ruleId: string, active: boolean): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { error } = await supabase.from("policy_rules").update({ active }).eq("id", ruleId).eq("agency_id", agency.id);
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't update the rule.") };
  revalidatePath(path(slug));
  return { ok: true, message: active ? "Rule turned on." : "Rule turned off." };
}

export async function deleteRule(slug: string, ruleId: string): Promise<ActionState> {
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { error } = await supabase.from("policy_rules").delete().eq("id", ruleId).eq("agency_id", agency.id);
  if (error) return { ok: false, message: dbErrorMessage(error, "Couldn't delete the rule.") };
  revalidatePath(path(slug));
  return { ok: true, message: "Rule deleted." };
}
