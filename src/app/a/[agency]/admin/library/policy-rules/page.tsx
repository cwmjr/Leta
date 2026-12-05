import type { Metadata } from "next";
import { AiProposals } from "@/components/library/ai-proposals";
import { ScaleIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { deleteRule, saveRule, setRuleActive } from "./actions";
import { RuleDialog, type RuleOptions } from "./rule-dialog";
import { SituationCheck } from "./situation-check";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Policy rules" };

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

export default function PolicyRulesPage({ params }: PageProps<"/a/[agency]/admin/library/policy-rules">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PolicyRulesPageContent params={params} />
    </Suspense>
  );
}

async function PolicyRulesPageContent({ params }: Pick<PageProps<"/a/[agency]/admin/library/policy-rules">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();

  const [rules, categories, events, forms, procedures, documents] = await Promise.all([
    supabase
      .from("policy_rules")
      .select(
        "id, name, description, source_document_id, source_quote, active, policy_rule_triggers(category_id, event_tag_id), policy_rule_requirements(form_id, procedure_id)",
      )
      .eq("agency_id", agency.id)
      .order("name"),
    supabase.from("categories").select("id, name").eq("agency_id", agency.id).order("name"),
    supabase.from("event_tags").select("id, label").eq("agency_id", agency.id).order("label"),
    supabase.from("department_forms").select("id, name, code").eq("agency_id", agency.id).is("archived_at", null).order("name"),
    supabase.from("procedures").select("id, title").eq("agency_id", agency.id).is("archived_at", null).order("title"),
    supabase.from("standards_documents").select("id, title").eq("agency_id", agency.id).order("title"),
  ]);

  const options: RuleOptions = {
    categories: (categories.data ?? []).map((c) => ({ id: c.id, label: c.name })),
    events: (events.data ?? []).map((t) => ({ id: t.id, label: t.label })),
    forms: (forms.data ?? []).map((f) => ({ id: f.id, label: f.code ? `${f.name} (${f.code})` : f.name })),
    procedures: (procedures.data ?? []).map((p) => ({ id: p.id, label: p.title })),
    documents: (documents.data ?? []).map((d) => ({ id: d.id, label: d.title })),
  };
  const label = (list: { id: string; label: string }[], id: string | null) => list.find((x) => x.id === id)?.label ?? "(deleted)";

  const rows = ((rules.data ?? []) as RuleRow[]).map((r) => ({
    ...r,
    categoryIds: r.policy_rule_triggers.flatMap((t) => (t.category_id ? [t.category_id] : [])),
    eventTagIds: r.policy_rule_triggers.flatMap((t) => (t.event_tag_id ? [t.event_tag_id] : [])),
    formIds: r.policy_rule_requirements.flatMap((q) => (q.form_id ? [q.form_id] : [])),
    procedureIds: r.policy_rule_requirements.flatMap((q) => (q.procedure_id ? [q.procedure_id] : [])),
  }));

  return (
    <>
      <PageHeader
        title="Policy rules"
        description="Spell out when your policy requires a form or procedure. Scenarios use these rules to decide which forms a trainee must complete, and scoring flags any that are missing."
        actions={<RuleDialog save={saveRule.bind(null, slug, null)} options={options} />}
      />
      <div className="mb-6 empty:hidden">
        <AiProposals slug={slug} agencyId={agency.id} kinds={["policy_rule"]} />
      </div>
      <div className="space-y-6">
        {rows.length > 0 && <SituationCheck rules={rows} options={options} />}
        {rows.length === 0 ? (
          <EmptyState icon={ScaleIcon} title="No policy rules yet">
            For example: category Domestic Violence + event Arrest requires the lethality assessment form and the DV
            arrest procedure; event Vehicle impound (any category) requires the storage form.
          </EmptyState>
        ) : (
          <ul className="divide-y rounded-xl border">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="font-medium">
                    {r.name} {!r.active && <Badge variant="outline">Off</Badge>}
                  </p>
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
                    {[
                      ...r.formIds.map((id) => label(options.forms, id)),
                      ...r.procedureIds.map((id) => `${label(options.procedures, id)} (procedure)`),
                    ].join(", ")}
                  </p>
                  {r.source_quote && (
                    <blockquote className="border-l-2 pl-2 text-xs text-muted-foreground italic">&ldquo;{r.source_quote}&rdquo;</blockquote>
                  )}
                </div>
                <ConfirmActionButton label={r.active ? "Turn off" : "Turn on"} action={setRuleActive.bind(null, slug, r.id, !r.active)}>
                  {r.active ? "Turn off" : "Turn on"}
                </ConfirmActionButton>
                <RuleDialog
                  save={saveRule.bind(null, slug, r.id)}
                  options={options}
                  initial={{
                    name: r.name,
                    description: r.description,
                    sourceDocumentId: r.source_document_id,
                    sourceQuote: r.source_quote,
                    active: r.active,
                    categoryIds: r.categoryIds,
                    eventTagIds: r.eventTagIds,
                    formIds: r.formIds,
                    procedureIds: r.procedureIds,
                  }}
                />
                <ConfirmActionButton label={`Delete ${r.name}`} confirm={`Delete the rule "${r.name}"?`} action={deleteRule.bind(null, slug, r.id)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
