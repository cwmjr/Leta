import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ClipboardCheckIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { ScenarioLine } from "@/components/training/assignment-card";
import { byCategory, listCategoryNames } from "@/lib/learn/store";
import { myWork } from "@/lib/scenarios/assignments";
import { requireMembership } from "@/lib/tenant/guards";
import { isStaffRole } from "@/lib/types";

export const metadata: Metadata = { title: "Practice" };

export default function PracticePage({ params }: PageProps<"/a/[agency]/practice">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

/** Scenarios any trainee may try, as often as they like, by category. */
async function Content({ params }: Pick<PageProps<"/a/[agency]/practice">, "params">) {
  const { agency: slug } = await params;
  const { agency, membership, user } = await requireMembership(slug);
  // Staff give practice scenarios out as work from Assignments.
  if (isStaffRole(membership.role)) redirect(`/a/${slug}/test`);
  const [{ practice }, categories] = await Promise.all([myWork(agency.id, user.id), listCategoryNames(agency.id)]);

  return (
    <>
      <PageHeader title="Practice" description="Open book, with no time limit. You get your results and AI feedback as soon as you hand in, and you can try again." />
      {practice.length === 0 ? (
        <EmptyState icon={ClipboardCheckIcon} title="No Practice Scenarios Yet">
          When your agency publishes practice scenarios, they&apos;ll be here.
        </EmptyState>
      ) : (
        <div className="max-w-4xl space-y-6">
          {byCategory(practice, (p) => p.scenario.category_id, categories).map((g) => (
            <section key={g.id || "other"} aria-labelledby={`practice-${g.id || "other"}`} className="space-y-1.5">
              <h2 id={`practice-${g.id || "other"}`} className="text-sm font-medium text-muted-foreground">
                {g.name}
              </h2>
              <ul className="divide-y rounded-xl border">
                {g.items.map((p) => (
                  <ScenarioLine key={p.scenario.id} slug={agency.slug} item={p} assignment={null} blocked={null} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
