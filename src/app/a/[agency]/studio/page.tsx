import type { Metadata } from "next";
import { Suspense } from "react";
import { PencilRulerIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { formatUsd } from "@/lib/ai/models";
import { getMonthSpend } from "@/lib/ai/usage";
import { listCategoryNames, listDrafts, listLessons, listModules } from "@/lib/learn/store";
import { requireMembership } from "@/lib/tenant/guards";
import { createModule, planModuleWithAi, reorderModules } from "./actions";
import { NewModuleDialog, PlanModuleForm } from "./module-forms";
import { ModuleList, type ModuleRow } from "./module-list";

export const metadata: Metadata = { title: "Studio" };
export const maxDuration = 300;

export default function StudioPage({ params }: PageProps<"/a/[agency]/studio">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<PageProps<"/a/[agency]/studio">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin", "fto"]);
  const [modules, lessons, drafts, categories, spent] = await Promise.all([
    listModules(agency.id),
    listLessons(agency.id),
    listDrafts(agency.id),
    listCategoryNames(agency.id),
    getMonthSpend(agency.id),
  ]);
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));
  const rows = modules.map((m): ModuleRow => {
    const own = lessons.filter((l) => l.module_id === m.id && !l.archived_at);
    return {
      id: m.id,
      title: m.title,
      category: categoryName.get(m.category_id ?? "") ?? "No category",
      status: m.status,
      lessons: own.length,
      live: own.filter((l) => l.current_version_id).length,
      drafts: own.filter((l) => (drafts.get(l.id)?.blocks.length ?? 0) > 0).length,
    };
  });
  const active = rows.filter((r) => r.status !== "archived");
  const archived = rows.filter((r) => r.status === "archived");

  return (
    <>
      <PageHeader
        title="Studio"
        description="Build the modules and lessons your trainees learn from."
        actions={
          <>
            <p className="text-sm text-muted-foreground">
              AI this month: {formatUsd(spent)} of {formatUsd(Number(agency.ai_monthly_budget_usd))}
            </p>
            <NewModuleDialog create={createModule.bind(null, slug)} categories={categories} />
          </>
        }
      />
      <div className="space-y-8">
        {isAiConfigured() && <PlanModuleForm slug={slug} plan={planModuleWithAi.bind(null, slug)} categories={categories} />}
        {active.length === 0 ? (
          <EmptyState icon={PencilRulerIcon} title="No modules yet">
            Plan one with AI, or create an empty module and write the lessons yourself.
          </EmptyState>
        ) : (
          <section className="space-y-3" aria-labelledby="modules-title">
            <h2 id="modules-title" className="text-lg font-semibold">
              Modules
            </h2>
            <ModuleList slug={slug} modules={active} reorder={reorderModules.bind(null, slug)} />
          </section>
        )}
        {archived.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-medium">Archived ({archived.length})</summary>
            <div className="mt-3">
              <ModuleList slug={slug} modules={archived} reorder={reorderModules.bind(null, slug)} />
            </div>
          </details>
        )}
      </div>
    </>
  );
}
