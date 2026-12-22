import type { Metadata } from "next";
import { AlertTriangleIcon, DownloadIcon, FileTextIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { describeDetails } from "@/lib/library/document-details";
import { formatBytes } from "@/lib/library/storage";
import { DOC_TYPE_LABELS, type StandardsDocument } from "@/lib/library/types";
import { deleteDocument, indexDocumentNow, recordDocument, searchLibrary, updateDocument } from "./actions";
import { DocumentSearch } from "./document-search";
import { EditDocumentDialog } from "./edit-document";
import { UploadDocumentForm } from "./upload-document";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Documents" };

// Indexing a long manual can take a minute or two; this also applies to the page's Server Actions.
export const maxDuration = 300;

export default function DocumentsPage({ params }: PageProps<"/a/[agency]/admin/library/documents">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DocumentsPageContent params={params} />
    </Suspense>
  );
}

function IndexStatus({ doc }: { doc: StandardsDocument }) {
  switch (doc.ingest_status) {
    case "ready":
      return (
        <Badge variant="outline" title={doc.ingested_at ? `Indexed ${new Date(doc.ingested_at).toLocaleString("en-US")}` : undefined}>
          Indexed · {doc.chunk_count} section{doc.chunk_count === 1 ? "" : "s"}
        </Badge>
      );
    case "processing":
      return <Badge variant="secondary">Indexing…</Badge>;
    case "failed":
      return (
        <Badge variant="destructive" title={doc.ingest_error ?? undefined}>
          Couldn&apos;t index
        </Badge>
      );
    default:
      return <Badge variant="secondary">Not indexed</Badge>;
  }
}

async function DocumentsPageContent({ params }: Pick<PageProps<"/a/[agency]/admin/library/documents">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { data } = await supabase
    .from("standards_documents")
    .select(
      "id, agency_id, title, doc_type, storage_path, file_name, mime_type, size_bytes, version_label, effective_on, revised_on, ingest_status, ingest_error, page_count, chunk_count, ingested_at, created_at",
    )
    .eq("agency_id", agency.id)
    .order("doc_type")
    .order("title");
  const docs = (data ?? []) as StandardsDocument[];
  const indexed = docs.filter((d) => d.ingest_status === "ready").length;

  return (
    <>
      <PageHeader
        title="Documents"
        description="Your report manual, policies and procedures, private to your agency. They're quoted in suggestions, lessons, scenarios and compliance checks."
      />
      <div className="space-y-6">
        <UploadDocumentForm
          agencyId={agency.id}
          record={recordDocument.bind(null, slug)}
          index={indexDocumentNow.bind(null, slug)}
        />
        {docs.length === 0 ? (
          <EmptyState icon={FileTextIcon} title="No Documents Yet">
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
                    {d.page_count ? ` · ${d.page_count} page${d.page_count === 1 ? "" : "s"}` : ""}
                    {describeDetails(d) && ` · ${describeDetails(d)}`}
                  </p>
                  {d.ingest_status === "failed" && d.ingest_error && (
                    <p className="mt-1 text-xs text-destructive">{d.ingest_error}</p>
                  )}
                  {d.ingest_status === "ready" && d.ingest_error && (
                    <p className="mt-1 flex items-start gap-1 text-xs text-muted-foreground">
                      <AlertTriangleIcon className="mt-px size-3.5 shrink-0" aria-hidden />
                      {d.ingest_error}
                    </p>
                  )}
                </div>
                <Badge variant="secondary">{DOC_TYPE_LABELS[d.doc_type]}</Badge>
                <IndexStatus doc={d} />
                {d.ingest_status !== "processing" && (
                  <ConfirmActionButton
                    label={`${d.ingest_status === "ready" ? "Re-index" : "Index"} ${d.title}`}
                    action={indexDocumentNow.bind(null, slug, d.id)}
                    variant="ghost"
                  >
                    {d.ingest_status === "ready" ? "Re-index" : d.ingest_status === "failed" ? "Retry" : "Index"}
                  </ConfirmActionButton>
                )}
                {d.ingest_status === "ready" && <EditDocumentDialog document={d} action={updateDocument.bind(null, slug)} />}
                <a
                  href={`/a/${slug}/admin/library/documents/${d.id}/download`}
                  className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
                  aria-label={`Download ${d.title}`}
                >
                  <DownloadIcon aria-hidden />
                </a>
                <ConfirmActionButton
                  label={`Delete ${d.title}`}
                  confirm={`Delete "${d.title}"? What was found in it is deleted too, except what your lessons, tests or the rest of your library use. This can't be undone.`}
                  action={deleteDocument.bind(null, slug, d.id)}
                />
              </li>
            ))}
          </ul>
        )}
        {indexed > 0 && <DocumentSearch search={searchLibrary.bind(null, slug)} />}
      </div>
    </>
  );
}
