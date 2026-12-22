import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArchiveIcon, ArchiveRestoreIcon, ArrowLeftIcon, EyeIcon, PencilRulerIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { getForm, getVersions } from "@/lib/library/forms";
import { createFormVersion, discardDraft, editPublished, publishVersion, setFormArchived, updateForm } from "../actions";
import { FormDetailsDialog } from "../form-details-dialog";
import { UploadLayout } from "./upload-layout";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Form" };

const LAYOUT_SOURCE: Record<string, string> = {
  acroform: "imported from PDF",
  ai_detected: "found automatically",
  manual: "drawn by hand",
};

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : "";

export default function FormPage({ params }: PageProps<"/a/[agency]/admin/library/forms/[formId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <FormPageContent params={params} />
    </Suspense>
  );
}

async function FormPageContent({ params }: Pick<PageProps<"/a/[agency]/admin/library/forms/[formId]">, "params">) {
  const { agency: slug, formId } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const form = await getForm(agency.id, formId);
  if (!form) notFound();

  const supabase = await createClient();
  const [versions, { data: docData }] = await Promise.all([
    getVersions(form.id),
    supabase.from("standards_documents").select("id, title").eq("agency_id", agency.id).order("title"),
  ]);
  const draft = versions.find((v) => v.status === "draft");
  const published = versions.find((v) => v.status === "published");
  const policy = docData?.find((d) => d.id === form.policy_document_id);
  const base = `/a/${slug}/admin/library/forms/${form.id}`;

  return (
    <>
      <Link
        href={`/a/${slug}/admin/library/forms`}
        className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" aria-hidden />
        All forms
      </Link>
      <PageHeader
        title={form.code ? `${form.name} (${form.code})` : form.name}
        description={
          <>
            {form.description || "No description yet."}
            {policy && <span className="block pt-1">Policy: {policy.title}</span>}
          </>
        }
        actions={
          <>
            <FormDetailsDialog action={updateForm.bind(null, slug, form.id)} documents={docData ?? []} form={form} />
            <ConfirmActionButton
              label={form.archived_at ? "Restore" : "Archive"}
              confirm={form.archived_at ? undefined : `Archive "${form.name}"? It's hidden from new scenarios; existing ones keep it.`}
              action={setFormArchived.bind(null, slug, form.id, !form.archived_at)}
            >
              {form.archived_at ? <ArchiveRestoreIcon aria-hidden /> : <ArchiveIcon aria-hidden />}
              {form.archived_at ? "Restore" : "Archive"}
            </ConfirmActionButton>
          </>
        }
      />

      <div className="space-y-6">
        {draft ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
            <div className="min-w-0 flex-1">
              <p className="font-medium">Draft v{draft.version_no}</p>
              <p className="text-sm text-muted-foreground">
                {draft.fieldCount} field{draft.fieldCount === 1 ? "" : "s"} · {draft.pages.length} page
                {draft.pages.length === 1 ? "" : "s"} · {LAYOUT_SOURCE[draft.layout_source]}. Trainees don&apos;t see
                drafts.
              </p>
            </div>
            <Link href={`${base}/versions/${draft.id}`} className={buttonVariants()}>
              <PencilRulerIcon aria-hidden />
              Edit layout
            </Link>
            <Link href={`${base}/versions/${draft.id}/preview`} className={buttonVariants({ variant: "outline" })}>
              <EyeIcon aria-hidden />
              Preview
            </Link>
            <ConfirmActionButton
              label="Publish"
              confirm={
                published
                  ? `Publish v${draft.version_no}? It replaces v${published.version_no} for new work; past submissions keep v${published.version_no}.`
                  : `Publish v${draft.version_no}? Trainees will see it in lessons and scenarios.`
              }
              action={publishVersion.bind(null, slug, form.id, draft.id)}
              variant="default"
            >
              Publish
            </ConfirmActionButton>
            <ConfirmActionButton
              label="Discard draft"
              confirm={`Discard Draft v${draft.version_no}? Its layout is deleted too. This can't be undone.`}
              action={discardDraft.bind(null, slug, form.id, draft.id)}
              variant="ghost"
            >
              Discard
            </ConfirmActionButton>
          </div>
        ) : published ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium">To change the layout, start a new draft</p>
              <p className="text-sm text-muted-foreground">
                The draft starts as a copy of v{published.version_no}. Submissions already made on v
                {published.version_no} keep showing that version.
              </p>
            </div>
            <ConfirmActionButton label="Edit layout" action={editPublished.bind(null, slug, form.id)} variant="default">
              <PencilRulerIcon aria-hidden />
              Edit layout
            </ConfirmActionButton>
          </div>
        ) : null}

        {!draft && (
          <UploadLayout
            agencyId={agency.id}
            formId={form.id}
            editorBase={`${base}/versions`}
            create={createFormVersion.bind(null, slug, form.id)}
          />
        )}

        {versions.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-muted-foreground">Versions</h2>
            <ul className="divide-y rounded-xl border">
              {versions.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="w-10 font-mono text-sm">v{v.version_no}</span>
                  <Badge variant={v.status === "published" ? "default" : v.status === "draft" ? "secondary" : "outline"}>
                    {v.status === "published" ? "Published" : v.status === "draft" ? "Draft" : "Older version"}
                  </Badge>
                  <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                    {v.fieldCount} fields · {v.source_file_name} · {LAYOUT_SOURCE[v.layout_source]}
                    {v.published_at ? ` · published ${when(v.published_at)}` : ` · created ${when(v.created_at)}`}
                  </span>
                  <Link
                    href={`${base}/versions/${v.id}${v.status === "draft" ? "" : "/preview"}`}
                    className={buttonVariants({ variant: "ghost", size: "sm" })}
                  >
                    {v.status === "draft" ? "Edit" : "View"}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
