import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BookMarkedIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { formatUsd } from "@/lib/ai/models";
import { getMonthSpend } from "@/lib/ai/usage";
import { listTrainingCases, listTrainingStatutes } from "@/lib/law/training";
import { contentByLaw } from "@/lib/scenarios/usage";
import { caseCitation } from "@/lib/law/types";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { addByCitation, addCase, addStatutes, draftElementsWithAi, removeCases, removeStatutes, setTrainingCategories, suggestForTraining } from "./actions";
import { PasteCitationsForm, SuggestForm } from "./add-forms";
import { TrainingList } from "./training-list";

export const metadata: Metadata = { title: "Training set" };

// Drafting elements for a batch of statutes can take a few minutes.
export const maxDuration = 300;

type Props = PageProps<"/a/[agency]/admin/library/training-set">;

export default function TrainingSetPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const [statutes, cases, { data: categories }, spent, usedIn] = await Promise.all([
    listTrainingStatutes(agency.id),
    listTrainingCases(agency.id),
    supabase.from("categories").select("id, name").eq("agency_id", agency.id).is("archived_at", null).order("sort_order").order("name"),
    getMonthSpend(agency.id),
    contentByLaw(agency.id),
  ]);
  const base = `/a/${slug}/admin/library`;
  const aiReady = isAiConfigured();

  return (
    <>
      <PageHeader
        title="Training set"
        description="The statutes and cases your agency trains on. Lessons, scenarios, grading and the tutor use these, and trainees see only the elements you've verified."
        actions={
          <p className="text-sm text-muted-foreground">
            AI this month: {formatUsd(spent)} of {formatUsd(Number(agency.ai_monthly_budget_usd))}
          </p>
        }
      />
      <div className="space-y-10">
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {aiReady && <SuggestForm suggest={suggestForTraining.bind(null, slug)} addStatutes={addStatutes.bind(null, slug)} addCase={addCase.bind(null, slug)} />}
          <PasteCitationsForm addByCitation={addByCitation.bind(null, slug)} addStatutes={addStatutes.bind(null, slug)} />
        </div>

        <section className="space-y-3" aria-labelledby="statutes-title">
          <h2 id="statutes-title" className="text-lg font-semibold">
            Statutes
          </h2>
          {statutes.length === 0 ? (
            <EmptyState icon={BookMarkedIcon} title="No statutes yet">
              Browse a code on the{" "}
              <Link href={`${base}/law`} className="underline">
                Law
              </Link>{" "}
              page and tick the sections or whole chapters you train on, or use one of the forms above.
            </EmptyState>
          ) : (
            <TrainingList
              kind="statute"
              items={statutes.map((s) => ({
                id: s.law_section_id,
                href: `${base}/training-set/${s.law_section_id}`,
                title: `${s.section.citation} ${s.section.heading}`.trim(),
                subtitle: s.section.source.title,
                categoryIds: s.categoryIds,
                status: s.elements_status,
                textChanged: s.textChanged,
                removed: s.section.removed_at !== null,
                usedIn: usedIn.get(s.law_section_id) ?? [],
              }))}
              categories={categories ?? []}
              setCategories={setTrainingCategories.bind(null, slug, "statute")}
              remove={removeStatutes.bind(null, slug)}
              draft={aiReady ? draftElementsWithAi.bind(null, slug) : undefined}
            />
          )}
        </section>

        <section className="space-y-3" aria-labelledby="cases-title">
          <h2 id="cases-title" className="text-lg font-semibold">
            Cases
          </h2>
          {cases.length === 0 ? (
            <p className="rounded-xl border border-dashed px-4 py-6 text-sm text-muted-foreground">
              No cases yet. Open one on the{" "}
              <Link href={`${base}/cases`} className="underline">
                Cases
              </Link>{" "}
              page to add it.
            </p>
          ) : (
            <TrainingList
              kind="case"
              items={cases.map((c) => ({
                id: c.case_id,
                href: `${base}/cases/${c.case_id}`,
                title: c.caseLaw.name,
                subtitle: [caseCitation(c.caseLaw), c.caseLaw.court].filter(Boolean).join(" · "),
                categoryIds: c.categoryIds,
                status: c.caseLaw.summary_status,
                treatment: c.caseLaw.treatment,
                usedIn: usedIn.get(c.case_id) ?? [],
              }))}
              categories={categories ?? []}
              setCategories={setTrainingCategories.bind(null, slug, "case")}
              remove={removeCases.bind(null, slug)}
            />
          )}
        </section>
      </div>
    </>
  );
}
