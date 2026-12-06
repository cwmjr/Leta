import type { Metadata } from "next";
import { Suspense } from "react";
import { SirenIcon } from "lucide-react";
import { AiBudget } from "@/components/insights/ai-budget";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { getMonthSpend } from "@/lib/ai/usage";
import { listCheckOverview } from "@/lib/compliance/store";
import { byCategory, listCategoryNames } from "@/lib/learn/store";
import { listReportTypes, listScenarioDrafts, listScenarios } from "@/lib/scenarios/store";
import { createClient } from "@/lib/supabase/server";
import { requireBuilder } from "@/lib/tenant/guards";
import { checkLatest } from "../compliance/actions";
import { createScenario, planScenariosWithAi, writeScenarioWithAi } from "./actions";
import { NewScenarioDialog, PlanScenariosForm } from "./scenario-forms";
import { ScenarioList, type ScenarioItem } from "./scenario-list";

export const metadata: Metadata = { title: "Scenarios" };
// AI writes one scenario per request.
export const maxDuration = 300;

export default function ScenariosPage({ params }: PageProps<"/a/[agency]/studio/scenarios">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<PageProps<"/a/[agency]/studio/scenarios">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireBuilder(slug);
  const supabase = await createClient();
  const [scenarios, drafts, categories, reportTypes, spent, { data: plans }, checks] = await Promise.all([
    listScenarios(agency.id),
    listScenarioDrafts(agency.id),
    listCategoryNames(agency.id),
    listReportTypes(agency.id),
    getMonthSpend(agency.id),
    supabase.from("scenario_plans").select("scenario_id, brief").eq("agency_id", agency.id).limit(1000),
    listCheckOverview(agency.id),
  ]);
  const briefs = new Map((plans ?? []).map((p) => [p.scenario_id as string, p.brief as string]));
  const items = scenarios.map((s): ScenarioItem & { categoryId: string | null; archived: boolean } => ({
    id: s.id,
    title: s.title,
    pool: s.pool,
    difficulty: s.difficulty,
    live: s.current_version_id !== null,
    draftTasks: drafts.get(s.id) ?? null,
    brief: briefs.get(s.id) ?? "",
    checks: checks.filter((c) => c.content_id === s.id),
    categoryId: s.category_id,
    archived: s.archived_at !== null,
  }));
  const active = items.filter((s) => !s.archived);
  const archived = items.filter((s) => s.archived);
  const aiReady = isAiConfigured();

  return (
    <>
      <PageHeader
        title="Scenarios"
        description="Calls your trainees work through: facts or a video, then a report, forms, procedure and law, scored against your answers."
        actions={<AiBudget agency={agency} spent={spent} />}
      />
      <div className="space-y-8">
        <details open={active.length === 0} className="rounded-xl border px-4 py-3">
          <summary className="cursor-pointer font-medium">Create a scenario</summary>
          <div className="mt-4 space-y-4">
            <NewScenarioDialog create={createScenario.bind(null, slug)} categories={categories} />
            {aiReady && <PlanScenariosForm plan={planScenariosWithAi.bind(null, slug)} categories={categories} reportTypes={reportTypes.filter((t) => !t.archived_at).map((t) => ({ id: t.id, name: t.name }))} />}
          </div>
        </details>
        {active.length === 0 ? (
          <EmptyState icon={SirenIcon} title="No scenarios yet">
            Plan some with AI, or create one and write it yourself.
          </EmptyState>
        ) : (
          <ScenarioList
            slug={slug}
            groups={byCategory(active, (s) => s.categoryId, categories).map((g) => ({ id: g.id, name: g.id ? g.name : "No category", scenarios: g.items }))}
            write={aiReady ? writeScenarioWithAi.bind(null, slug) : undefined}
            check={async (scenarioId) => {
              "use server";
              return checkLatest(slug, "scenario", scenarioId, "written");
            }}
          />
        )}
        {archived.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-medium">Archived ({archived.length})</summary>
            <div className="mt-3">
              <ScenarioList slug={slug} groups={[{ id: "archived", name: "Archived", scenarios: archived }]} />
            </div>
          </details>
        )}
      </div>
    </>
  );
}
