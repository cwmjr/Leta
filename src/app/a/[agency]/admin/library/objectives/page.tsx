import type { Metadata } from "next";
import { AiProposals } from "@/components/library/ai-proposals";
import { TargetIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { OBJECTIVE_KIND_LABELS, type Objective } from "@/lib/library/types";
import { createObjective, deleteObjective, updateObjective } from "./actions";
import { ObjectiveDialog } from "./objective-forms";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Objectives" };

export default function ObjectivesPage({ params }: PageProps<"/a/[agency]/admin/library/objectives">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ObjectivesPageContent params={params} />
    </Suspense>
  );
}

async function ObjectivesPageContent({ params }: Pick<PageProps<"/a/[agency]/admin/library/objectives">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();

  const [{ data: objectiveData }, { data: categoryData }] = await Promise.all([
    supabase
      .from("objectives")
      .select("id, agency_id, category_id, code, title, description, kind, sort_order, archived_at")
      .eq("agency_id", agency.id)
      .order("code"),
    supabase.from("categories").select("id, name").eq("agency_id", agency.id).order("name"),
  ]);
  const objectives = (objectiveData ?? []) as Objective[];
  const categories = categoryData ?? [];
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));

  // Group by category, uncategorised last.
  const groups = new Map<string, Objective[]>();
  for (const o of objectives) {
    const k = o.category_id ?? "";
    groups.set(k, [...(groups.get(k) ?? []), o]);
  }
  const ordered = [...groups.entries()].sort(([a], [b]) =>
    a === "" ? 1 : b === "" ? -1 : (categoryName.get(a) ?? "").localeCompare(categoryName.get(b) ?? ""),
  );

  return (
    <>
      <PageHeader
        title="Objectives"
        description="What a trainee must be able to do. Lessons teach objectives and scenarios test them, so results show exactly which skills need work."
        actions={<ObjectiveDialog action={createObjective.bind(null, slug)} categories={categories} />}
      />
      <div className="mb-6 empty:hidden">
        <AiProposals slug={slug} agencyId={agency.id} kinds={["objective"]} />
      </div>
      {objectives.length === 0 ? (
        <EmptyState icon={TargetIcon} title="No objectives yet">
          For example: <span className="font-mono">DV-01</span> &ldquo;Identify the elements of domestic
          assault&rdquo;, or <span className="font-mono">DV-04</span> &ldquo;Complete the LAVNS form after a DV
          arrest&rdquo;.
        </EmptyState>
      ) : (
        <div className="space-y-6">
          {ordered.map(([categoryId, items]) => (
            <section key={categoryId || "none"} className="space-y-2">
              <h2 className="text-sm font-semibold text-muted-foreground">
                {categoryId ? categoryName.get(categoryId) : "No category"}
              </h2>
              <ul className="divide-y rounded-xl border">
                {items.map((o) => (
                  <li key={o.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="w-20 shrink-0 font-mono text-sm">{o.code}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{o.title}</p>
                      {o.description && <p className="truncate text-xs text-muted-foreground">{o.description}</p>}
                    </div>
                    <Badge variant="secondary">{OBJECTIVE_KIND_LABELS[o.kind]}</Badge>
                    <ObjectiveDialog
                      action={updateObjective.bind(null, slug, o.id)}
                      categories={categories}
                      objective={o}
                    />
                    <ConfirmActionButton
                      label={`Delete ${o.code}`}
                      confirm={`Delete objective ${o.code}?`}
                      action={deleteObjective.bind(null, slug, o.id)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
