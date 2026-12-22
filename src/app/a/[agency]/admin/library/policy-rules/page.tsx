import type { Metadata } from "next";
import { AiProposals } from "@/components/library/ai-proposals";
import { ScaleIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { deleteRule, saveRule, setRuleActive } from "./actions";
import { RuleDialog } from "./rule-dialog";
import { RuleSummary, loadRules, ruleInput } from "./rules";
import { SituationCheck } from "./situation-check";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Policy Rules" };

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
  const { rows, options } = await loadRules(agency.id);

  return (
    <>
      <PageHeader
        title="Policy Rules"
        description="When your policy requires a form or procedure. Scenarios use these rules to decide which forms are required, and scoring flags any that are missing."
        actions={<RuleDialog save={saveRule.bind(null, slug, null)} options={options} />}
      />
      <div className="mb-6 empty:hidden">
        <AiProposals slug={slug} agencyId={agency.id} kinds={["policy_rule"]} />
      </div>
      <div className="space-y-6">
        {rows.length > 0 && <SituationCheck rules={rows} options={options} />}
        {rows.length === 0 ? (
          <EmptyState icon={ScaleIcon} title="No Policy Rules Yet">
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
                  <RuleSummary rule={r} options={options} />
                </div>
                <ConfirmActionButton label={r.active ? "Turn off" : "Turn on"} action={setRuleActive.bind(null, slug, r.id, !r.active)}>
                  {r.active ? "Turn off" : "Turn on"}
                </ConfirmActionButton>
                <RuleDialog
                  save={saveRule.bind(null, slug, r.id)}
                  options={options}
                  initial={ruleInput(r)}
                />
                <ConfirmActionButton label={`Delete ${r.name}`} confirm={`Delete Rule "${r.name}"?`} action={deleteRule.bind(null, slug, r.id)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
