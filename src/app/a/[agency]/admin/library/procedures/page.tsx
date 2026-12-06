import type { Metadata } from "next";
import { AiProposals } from "@/components/library/ai-proposals";
import Link from "next/link";
import { ChevronRightIcon, ListChecksIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { createProcedure } from "./actions";
import { CreateProcedureDialog } from "./create-procedure-dialog";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Procedures" };

export default function ProceduresPage({ params }: PageProps<"/a/[agency]/admin/library/procedures">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ProceduresPageContent params={params} />
    </Suspense>
  );
}

async function ProceduresPageContent({ params }: Pick<PageProps<"/a/[agency]/admin/library/procedures">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const [{ data: procedures }, { data: categories }, { data: documents }] = await Promise.all([
    supabase.from("procedures").select("id, title, description, category_id, steps").eq("agency_id", agency.id).order("title"),
    supabase.from("categories").select("id, name").eq("agency_id", agency.id).order("name"),
    supabase.from("standards_documents").select("id, title").eq("agency_id", agency.id).order("title"),
  ]);
  const categoryName = new Map((categories ?? []).map((c) => [c.id, c.name]));

  return (
    <>
      <PageHeader
        title="Procedures"
        description="Step-by-step procedures from your policy. Lessons teach them, and scenarios test whether trainees follow them in the right order."
        actions={
          <CreateProcedureDialog action={createProcedure.bind(null, slug)} categories={categories ?? []} documents={documents ?? []} />
        }
      />
      <div className="mb-6 empty:hidden">
        <AiProposals slug={slug} agencyId={agency.id} kinds={["procedure"]} />
      </div>
      {!procedures?.length ? (
        <EmptyState icon={ListChecksIcon} title="No Procedures Yet">
          For example: a domestic violence arrest, a vehicle impound and inventory, or evidence intake.
        </EmptyState>
      ) : (
        <ul className="divide-y rounded-xl border">
          {procedures.map((p) => (
            <li key={p.id}>
              <Link href={`/a/${slug}/admin/library/procedures/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50">
                <ListChecksIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{p.title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {(p.steps as unknown[]).length} step{(p.steps as unknown[]).length === 1 ? "" : "s"}
                    {p.category_id && ` · ${categoryName.get(p.category_id) ?? ""}`}
                  </p>
                </div>
                <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
