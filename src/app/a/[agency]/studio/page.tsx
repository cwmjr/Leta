import type { Metadata } from "next";
import { Suspense } from "react";
import { CopyIcon, PencilRulerIcon, PlusIcon } from "lucide-react";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { AiBudget } from "@/components/insights/ai-budget";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { getMonthSpend } from "@/lib/ai/usage";
import { estimateMinutes } from "@/lib/learn/blocks";
import { STARTER_MODULES } from "@/lib/learn/starter";
import { listCategoryNames, listDemoModules, listDrafts, listLessons, listModules } from "@/lib/learn/store";
import { requireBuilder } from "@/lib/tenant/guards";
import { addStarterModule, copyDemoModule, createModule, planModuleWithAi, reorderModules } from "./actions";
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
  const { agency } = await requireBuilder(slug);
  const [modules, lessons, drafts, categories, spent, demos] = await Promise.all([
    listModules(agency.id),
    listLessons(agency.id),
    listDrafts(agency.id),
    listCategoryNames(agency.id),
    getMonthSpend(agency.id),
    agency.is_demo ? [] : listDemoModules(),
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
  // Starter modules this agency hasn't added yet.
  const starters = STARTER_MODULES.filter((m) => !modules.some((x) => x.title === m.title));

  return (
    <>
      <PageHeader
        title="Studio"
        description="Build the modules and lessons your trainees learn from."
        actions={<AiBudget agency={agency} spent={spent} />}
      />
      <div className="space-y-8">
        <details open={active.length === 0} className="rounded-xl border px-4 py-3">
          <summary className="cursor-pointer font-medium">Create a Module</summary>
          <div className="mt-4 space-y-4">
            {starters.map((m) => (
              <div key={m.key} className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
                <div className="min-w-60 flex-1 space-y-1">
                  <p className="font-medium">Start with {m.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {m.lessons.length} short lessons, about {m.lessons.reduce((n, l) => n + estimateMinutes(l.content.blocks), 0)} minutes in all, that work for any agency: {m.lessons.map((l) => l.title).join(", ")}. They come in as drafts for you to read, change and publish.
                  </p>
                </div>
                <ConfirmActionButton label={`Add ${m.title}`} variant="default" action={addStarterModule.bind(null, slug, m.key)}>
                  <PlusIcon aria-hidden />
                  Add it
                </ConfirmActionButton>
              </div>
            ))}
            <NewModuleDialog create={createModule.bind(null, slug)} categories={categories} />
            {isAiConfigured() && <PlanModuleForm slug={slug} plan={planModuleWithAi.bind(null, slug)} categories={categories} />}
            {demos.length > 0 && <a href="#demos-title" className="inline-block text-sm underline underline-offset-4">Start from a Demo Module</a>}
          </div>
        </details>
        {active.length === 0 ? (
          <EmptyState icon={PencilRulerIcon} title="No Modules Yet">
            Start with a ready-made module, plan one with AI, or create an empty module and write the lessons yourself.
          </EmptyState>
        ) : (
          <section className="space-y-3" aria-labelledby="modules-title">
            <h2 id="modules-title" className="text-lg font-semibold">
              Modules
            </h2>
            <ModuleList slug={slug} modules={active} reorder={reorderModules.bind(null, slug)} />
          </section>
        )}
        {demos.length > 0 && (
          <section className="space-y-3" aria-labelledby="demos-title">
            <div className="space-y-1">
              <h2 id="demos-title" className="text-lg font-semibold">
                Start from a Demo Module
              </h2>
              <p className="text-sm text-muted-foreground">Copies its lessons here as drafts. You swap in your own policy, forms and procedures before publishing.</p>
            </div>
            <ul className="divide-y rounded-xl border">
              {demos.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-60 flex-1">
                    <p className="font-medium">{d.title}</p>
                    <p className="text-sm text-muted-foreground">
                      {d.lessons} {Number(d.lessons) === 1 ? "lesson" : "lessons"}
                      {d.description && `. ${d.description}`}
                    </p>
                  </div>
                  <ConfirmActionButton label={`Copy ${d.title}`} action={copyDemoModule.bind(null, slug, d.id)}>
                    <CopyIcon aria-hidden />
                    Copy
                  </ConfirmActionButton>
                </li>
              ))}
            </ul>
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
