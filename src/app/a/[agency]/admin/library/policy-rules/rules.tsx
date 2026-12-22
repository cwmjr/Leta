import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { RuleInput } from "./actions";
import type { Option, RuleOptions } from "./rule-dialog";

type RuleRow = {
  id: string;
  name: string;
  description: string;
  source_document_id: string | null;
  source_quote: string;
  active: boolean;
  policy_rule_triggers: { category_id: string | null; event_tag_id: string | null }[];
  policy_rule_requirements: { form_id: string | null; procedure_id: string | null }[];
};
export type Rule = Omit<RuleRow, "policy_rule_triggers" | "policy_rule_requirements"> & {
  categoryIds: string[];
  eventTagIds: string[];
  formIds: string[];
  procedureIds: string[];
};

/** An agency's policy rules, and everything a rule can point at. */
export async function loadRules(agencyId: string): Promise<{ rows: Rule[]; options: RuleOptions }> {
  const supabase = await createClient();
  const [rules, categories, events, forms, procedures, documents] = await Promise.all([
    supabase
      .from("policy_rules")
      .select(
        "id, name, description, source_document_id, source_quote, active, policy_rule_triggers(category_id, event_tag_id), policy_rule_requirements(form_id, procedure_id)",
      )
      .eq("agency_id", agencyId)
      .order("name"),
    supabase.from("categories").select("id, name").eq("agency_id", agencyId).order("name"),
    supabase.from("event_tags").select("id, label").eq("agency_id", agencyId).order("label"),
    supabase.from("department_forms").select("id, name, code").eq("agency_id", agencyId).is("archived_at", null).order("name"),
    supabase.from("procedures").select("id, title").eq("agency_id", agencyId).is("archived_at", null).order("title"),
    supabase.from("standards_documents").select("id, title").eq("agency_id", agencyId).order("title"),
  ]);
  return {
    options: {
      categories: (categories.data ?? []).map((c) => ({ id: c.id, label: c.name })),
      events: (events.data ?? []).map((t) => ({ id: t.id, label: t.label })),
      forms: (forms.data ?? []).map((f) => ({ id: f.id, label: f.code ? `${f.name} (${f.code})` : f.name })),
      procedures: (procedures.data ?? []).map((p) => ({ id: p.id, label: p.title })),
      documents: (documents.data ?? []).map((d) => ({ id: d.id, label: d.title })),
    },
    rows: ((rules.data ?? []) as RuleRow[]).map(({ policy_rule_triggers: triggers, policy_rule_requirements: requirements, ...r }) => ({
      ...r,
      categoryIds: triggers.flatMap((t) => (t.category_id ? [t.category_id] : [])),
      eventTagIds: triggers.flatMap((t) => (t.event_tag_id ? [t.event_tag_id] : [])),
      formIds: requirements.flatMap((q) => (q.form_id ? [q.form_id] : [])),
      procedureIds: requirements.flatMap((q) => (q.procedure_id ? [q.procedure_id] : [])),
    })),
  };
}

/** A rule as the edit form takes it. */
export const ruleInput = (r: Rule): RuleInput => ({
  name: r.name,
  description: r.description,
  sourceDocumentId: r.source_document_id,
  sourceQuote: r.source_quote,
  active: r.active,
  categoryIds: r.categoryIds,
  eventTagIds: r.eventTagIds,
  formIds: r.formIds,
  procedureIds: r.procedureIds,
});

const label = (list: Option[], id: string) => list.find((x) => x.id === id)?.label ?? "(deleted)";

/** "When Traffic with Arrest → requires …", and the words of the policy it comes from. */
export function RuleSummary({ rule: r, options }: { rule: Rule; options: RuleOptions }) {
  return (
    <>
      <p className="text-sm">
        <span className="text-muted-foreground">When </span>
        {r.categoryIds.length ? r.categoryIds.map((id) => label(options.categories, id)).join(" or ") : "any category"}
        {r.eventTagIds.length > 0 && (
          <>
            <span className="text-muted-foreground"> with </span>
            {r.eventTagIds.map((id) => label(options.events, id)).join(" and ")}
          </>
        )}
        <span className="text-muted-foreground"> → requires </span>
        {[...r.formIds.map((id) => label(options.forms, id)), ...r.procedureIds.map((id) => `${label(options.procedures, id)} (procedure)`)].join(", ")}
      </p>
      {r.source_quote && <blockquote className="border-l-2 pl-2 text-xs text-muted-foreground italic">&ldquo;{r.source_quote}&rdquo;</blockquote>}
    </>
  );
}
