import type { Metadata } from "next";
import { Suspense } from "react";
import { ShieldCheckIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { formatUsd } from "@/lib/ai/models";
import { getMonthSpend } from "@/lib/ai/usage";
import { listCheckOverview } from "@/lib/compliance/store";
import { ASSISTIVE_NOTE, type CheckOverview } from "@/lib/compliance/types";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { checkContent, refreshCompliance } from "./actions";
import { ComplianceList, type CheckGroup } from "./compliance-list";

export const metadata: Metadata = { title: "Compliance" };
export const maxDuration = 300;

export default function CompliancePage({ params }: PageProps<"/a/[agency]/studio/compliance">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

/** When the agency last added policy, or changed a rule about what calls need. */
async function policyChangedAt(agencyId: string): Promise<string | null> {
  const supabase = await createClient();
  const [{ data: documents }, { data: rules }] = await Promise.all([
    supabase.from("standards_documents").select("ingested_at").eq("agency_id", agencyId).eq("ingest_status", "ready").not("ingested_at", "is", null).order("ingested_at", { ascending: false }).limit(1),
    supabase.from("policy_rules").select("updated_at").eq("agency_id", agencyId).order("updated_at", { ascending: false }).limit(1),
  ]);
  return [documents?.[0]?.ingested_at, rules?.[0]?.updated_at].filter((x): x is string => !!x).sort().at(-1) ?? null;
}

async function Content({ params }: Pick<PageProps<"/a/[agency]/studio/compliance">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin", "fto"]);
  const [all, policyAt, spent] = await Promise.all([listCheckOverview(agency.id), policyChangedAt(agency.id), getMonthSpend(agency.id)]);

  const left = new Set(all);
  const take = (which: (o: CheckOverview) => boolean) => {
    const items = [...left].filter(which);
    for (const i of items) left.delete(i);
    return items;
  };
  const live = (o: CheckOverview) => o.version_status === "published";
  const groups: CheckGroup[] = [
    { id: "serious", title: "Serious findings", note: "Fix them in a draft, dismiss them with a reason, or set them aside for a legal advisor.", items: take((o) => o.high > 0), due: false },
    { id: "changed", title: "A source changed", note: "Something these rely on isn't what it was. LETA checks them again by itself, as far as your AI budget goes.", items: take((o) => live(o) && !!o.outdated_by), due: true },
    { id: "never", title: "Published without a check", note: "", items: take((o) => live(o) && !o.check_id), due: true },
    { id: "policy", title: "Checked before your policy changed", note: "You've added a document or changed a policy rule since. If it touches these, check them again.", items: take((o) => live(o) && !!policyAt && !!o.checked_at && o.checked_at < policyAt), due: false },
    { id: "findings", title: "Smaller findings", note: "", items: take((o) => o.medium + o.low > 0), due: false },
    { id: "fine", title: "Nothing found", note: "", items: take((o) => !!o.check_id), due: false, folded: true },
    { id: "drafts", title: "Drafts that haven't been checked", note: "", items: take(() => true), due: false, folded: true },
  ];

  return (
    <>
      <PageHeader
        title="Compliance"
        description="Your lessons and scenarios, checked against the law, cases and policy in your library."
        actions={
          <p className="text-sm text-muted-foreground">
            AI this month: {formatUsd(spent)} of {formatUsd(Number(agency.ai_monthly_budget_usd))}
          </p>
        }
      />
      {all.length === 0 ? (
        <EmptyState icon={ShieldCheckIcon} title="Nothing to check yet">
          Lessons and scenarios show up here once they have content. Each is checked before it&apos;s published.
        </EmptyState>
      ) : (
        <ComplianceList
          slug={slug}
          groups={groups}
          refresh={refreshCompliance.bind(null, slug)}
          check={
            isAiConfigured()
              ? async (kind, versionId) => {
                  "use server";
                  return checkContent(slug, { kind, versionId }, "asked");
                }
              : undefined
          }
        />
      )}
      <p className="mt-8 text-xs text-muted-foreground">{ASSISTIVE_NOTE}</p>
    </>
  );
}
