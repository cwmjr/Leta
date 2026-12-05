import type { Metadata } from "next";
import { AiProposals } from "@/components/library/ai-proposals";
import { Suspense } from "react";
import { FolderTreeIcon, ZapIcon } from "lucide-react";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import type { Category, EventTag } from "@/lib/library/types";
import { createCategory, createEventTag, deleteCategory, deleteEventTag, updateCategory } from "./actions";
import { CreateCategoryForm, CreateEventTagForm, EditCategoryDialog } from "./category-forms";

export const metadata: Metadata = { title: "Categories & events" };

export default function CategoriesPage({ params }: PageProps<"/a/[agency]/admin/library/categories">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Categories params={params} />
    </Suspense>
  );
}

async function Categories({ params }: { params: Promise<{ agency: string }> }) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();

  const [{ data: categoryData }, { data: tagData }] = await Promise.all([
    supabase
      .from("categories")
      .select("id, agency_id, name, description, sort_order, archived_at")
      .eq("agency_id", agency.id)
      .order("sort_order")
      .order("name"),
    supabase
      .from("event_tags")
      .select("id, agency_id, key, label, description")
      .eq("agency_id", agency.id)
      .order("label"),
  ]);
  const categories = (categoryData ?? []) as Category[];
  const tags = (tagData ?? []) as EventTag[];

  return (
    <>
      <PageHeader
        title="Categories & events"
        description="Categories organize lessons and scenarios, and let you assign a whole category at once. Events are things that happen in a scenario, like an arrest or an impound, that your policy rules react to."
      />
      <div className="mb-6 empty:hidden">
        <AiProposals slug={slug} agencyId={agency.id} kinds={["category", "event_tag"]} />
      </div>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Categories</h2>
        <CreateCategoryForm action={createCategory.bind(null, slug)} />
        {categories.length === 0 ? (
          <EmptyState icon={FolderTreeIcon} title="No categories yet">
            Start with the call types your trainees handle most, such as Domestic Violence, Theft or DUI.
          </EmptyState>
        ) : (
          <ul className="divide-y rounded-xl border">
            {categories.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{c.name}</p>
                  {c.description && <p className="truncate text-sm text-muted-foreground">{c.description}</p>}
                </div>
                <EditCategoryDialog
                  action={updateCategory.bind(null, slug, c.id)}
                  name={c.name}
                  description={c.description}
                />
                <ConfirmActionButton
                  label={`Delete ${c.name}`}
                  confirm={`Delete the category "${c.name}"? Objectives and procedures in it become uncategorised, and policy rules stop matching it.`}
                  action={deleteCategory.bind(null, slug, c.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-10 space-y-4">
        <h2 className="text-lg font-semibold">Events</h2>
        <CreateEventTagForm action={createEventTag.bind(null, slug)} />
        {tags.length === 0 ? (
          <EmptyState icon={ZapIcon} title="No events yet">
            Add the events your policy reacts to, for example Arrest, Warrant, Vehicle impound or Use of force.
          </EmptyState>
        ) : (
          <ul className="divide-y rounded-xl border">
            {tags.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {t.label} <span className="ml-1 font-mono text-xs text-muted-foreground">{t.key}</span>
                  </p>
                  {t.description && <p className="truncate text-sm text-muted-foreground">{t.description}</p>}
                </div>
                <ConfirmActionButton
                  label={`Delete ${t.label}`}
                  confirm={`Delete the event "${t.label}"? Policy rules stop reacting to it.`}
                  action={deleteEventTag.bind(null, slug, t.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
