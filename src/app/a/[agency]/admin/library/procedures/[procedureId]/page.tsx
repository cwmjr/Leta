import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import type { Procedure } from "@/lib/library/types";
import { deleteProcedure, saveProcedure } from "../actions";
import { ProcedureEditor } from "./procedure-editor";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Procedure" };

export default function ProcedurePage({ params }: PageProps<"/a/[agency]/admin/library/procedures/[procedureId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ProcedurePageContent params={params} />
    </Suspense>
  );
}

async function ProcedurePageContent({ params }: Pick<PageProps<"/a/[agency]/admin/library/procedures/[procedureId]">, "params">) {
  const { agency: slug, procedureId } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const [{ data }, { data: categories }, { data: documents }] = await Promise.all([
    supabase
      .from("procedures")
      .select("id, agency_id, title, description, category_id, steps, flowchart, source_document_id, archived_at")
      .eq("id", procedureId)
      .eq("agency_id", agency.id)
      .maybeSingle(),
    supabase.from("categories").select("id, name").eq("agency_id", agency.id).order("name"),
    supabase.from("standards_documents").select("id, title").eq("agency_id", agency.id).order("title"),
  ]);
  if (!data) notFound();
  const p = data as Procedure;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link
          href={`/a/${slug}/admin/library/procedures`}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon className="size-4" aria-hidden />
          All procedures
        </Link>
        <div className="flex-1" />
        <ConfirmActionButton
          label="Delete procedure"
          confirm={`Delete "${p.title}"? Policy rules that require it stop requiring it.`}
          action={deleteProcedure.bind(null, slug, p.id)}
        >
          Delete
        </ConfirmActionButton>
      </div>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">{p.title}</h1>
      <ProcedureEditor
        initial={{
          title: p.title,
          description: p.description,
          categoryId: p.category_id,
          sourceDocumentId: p.source_document_id,
          steps: p.steps,
          flowchart: p.flowchart,
        }}
        categories={categories ?? []}
        documents={documents ?? []}
        save={saveProcedure.bind(null, slug, p.id)}
      />
    </>
  );
}
