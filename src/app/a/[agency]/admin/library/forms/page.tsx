import type { Metadata } from "next";
import { AiProposals } from "@/components/library/ai-proposals";
import Link from "next/link";
import { ChevronRightIcon, ClipboardListIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { createForm } from "./actions";
import { FormDetailsDialog } from "./form-details-dialog";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Forms" };

type Row = {
  id: string;
  name: string;
  code: string;
  description: string;
  archived_at: string | null;
  current_version_id: string | null;
  form_versions: { id: string; version_no: number; status: string }[];
};

export default function FormsPage({ params }: PageProps<"/a/[agency]/admin/library/forms">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <FormsPageContent params={params} />
    </Suspense>
  );
}

async function FormsPageContent({ params }: Pick<PageProps<"/a/[agency]/admin/library/forms">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();

  const [{ data: formData }, { data: docData }] = await Promise.all([
    supabase
      .from("department_forms")
      .select("id, name, code, description, archived_at, current_version_id, form_versions!form_versions_agency_id_form_id_fkey(id, version_no, status)")
      .eq("agency_id", agency.id)
      .order("name"),
    supabase.from("standards_documents").select("id, title").eq("agency_id", agency.id).order("title"),
  ]);
  const forms = (formData ?? []) as unknown as Row[];
  const active = forms.filter((f) => !f.archived_at);
  const archived = forms.filter((f) => f.archived_at);

  const status = (f: Row) => {
    const published = f.form_versions.find((v) => v.status === "published");
    const draft = f.form_versions.find((v) => v.status === "draft");
    return (
      <div className="flex shrink-0 items-center gap-1.5">
        {published ? <Badge>v{published.version_no} published</Badge> : <Badge variant="outline">Not published</Badge>}
        {draft && <Badge variant="secondary">Draft v{draft.version_no}</Badge>}
      </div>
    );
  };

  const list = (rows: Row[]) => (
    <ul className="divide-y rounded-xl border">
      {rows.map((f) => (
        <li key={f.id}>
          <Link
            href={`/a/${slug}/admin/library/forms/${f.id}`}
            className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
          >
            <ClipboardListIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {f.name}
                {f.code && <span className="ml-2 font-mono text-xs text-muted-foreground">{f.code}</span>}
              </p>
              {f.description && <p className="truncate text-xs text-muted-foreground">{f.description}</p>}
            </div>
            {status(f)}
            <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <PageHeader
        title="Forms"
        description="Upload a blank form as a PDF or a scan. Elassan turns it into a fillable copy that looks like the original, so trainees practice on the real thing and every cell can be graded."
        actions={<FormDetailsDialog action={createForm.bind(null, slug)} documents={docData ?? []} />}
      />
      <div className="mb-6 empty:hidden">
        <AiProposals slug={slug} agencyId={agency.id} kinds={["field_guidance"]} />
      </div>
      {active.length === 0 ? (
        <EmptyState icon={ClipboardListIcon} title="No forms yet">
          Add the forms your officers fill out most, such as a lethality assessment after a DV arrest or
          a vehicle storage form after an impound.
        </EmptyState>
      ) : (
        list(active)
      )}
      {archived.length > 0 && (
        <section className="mt-8 space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground">Archived</h2>
          {list(archived)}
        </section>
      )}
    </>
  );
}
