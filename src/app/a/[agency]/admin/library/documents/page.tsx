import type { Metadata } from "next";
import { DownloadIcon, FileTextIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { formatBytes } from "@/lib/library/storage";
import { DOC_TYPE_LABELS, type StandardsDocument } from "@/lib/library/types";
import { deleteDocument, recordDocument } from "./actions";
import { UploadDocumentForm } from "./upload-document";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Documents" };

export default function DocumentsPage({ params }: PageProps<"/a/[agency]/admin/library/documents">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DocumentsPageContent params={params} />
    </Suspense>
  );
}

async function DocumentsPageContent({ params }: Pick<PageProps<"/a/[agency]/admin/library/documents">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { data } = await supabase
    .from("standards_documents")
    .select(
      "id, agency_id, title, doc_type, storage_path, file_name, mime_type, size_bytes, version_label, effective_on, ingest_status, created_at",
    )
    .eq("agency_id", agency.id)
    .order("doc_type")
    .order("title");
  const docs = (data ?? []) as StandardsDocument[];

  return (
    <>
      <PageHeader
        title="Documents"
        description="Your report-writing manual, policies and procedures. They stay private to your agency. Once AI is switched on, lessons, scenarios and the compliance audit are grounded in them."
      />
      <div className="space-y-6">
        <UploadDocumentForm agencyId={agency.id} record={recordDocument.bind(null, slug)} />
        {docs.length === 0 ? (
          <EmptyState icon={FileTextIcon} title="No documents yet">
            Start with your report-writing manual and the policies behind your forms, for example your
            domestic violence arrest policy.
          </EmptyState>
        ) : (
          <ul className="divide-y rounded-xl border">
            {docs.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <FileTextIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{d.title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {d.file_name} · {formatBytes(d.size_bytes)}
                    {d.version_label && ` · ${d.version_label}`}
                    {d.effective_on && ` · effective ${new Date(`${d.effective_on}T00:00:00`).toLocaleDateString("en-US", { dateStyle: "medium" })}`}
                  </p>
                </div>
                <Badge variant="secondary">{DOC_TYPE_LABELS[d.doc_type]}</Badge>
                <a
                  href={`/a/${slug}/admin/library/documents/${d.id}/download`}
                  className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
                  aria-label={`Download ${d.title}`}
                >
                  <DownloadIcon aria-hidden />
                </a>
                <ConfirmActionButton
                  label={`Delete ${d.title}`}
                  confirm={`Delete "${d.title}"? Forms, procedures and rules that cite it keep working but lose the link.`}
                  action={deleteDocument.bind(null, slug, d.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
