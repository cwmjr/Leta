import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon, PencilRulerIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { requireMembership } from "@/lib/tenant/guards";
import { getForm, getVersionWithFields } from "@/lib/library/forms";
import { FormPreview } from "./form-preview";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Preview form" };

export default function PreviewVersionPage({ params }: PageProps<"/a/[agency]/admin/library/forms/[formId]/versions/[versionId]/preview">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PreviewVersionPageContent params={params} />
    </Suspense>
  );
}

async function PreviewVersionPageContent({ params }: Pick<PageProps<"/a/[agency]/admin/library/forms/[formId]/versions/[versionId]/preview">, "params">) {
  const { agency: slug, formId, versionId } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const [form, data] = await Promise.all([getForm(agency.id, formId), getVersionWithFields(agency.id, formId, versionId)]);
  if (!form || !data) notFound();
  const base = `/a/${slug}/admin/library/forms/${form.id}`;
  const v = data.version;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={base} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeftIcon className="size-4" aria-hidden />
          Back
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">
          {form.name} · v{v.version_no}
        </h1>
        <Badge variant={v.status === "published" ? "default" : v.status === "draft" ? "secondary" : "outline"}>
          {v.status === "published" ? "Published" : v.status === "draft" ? "Draft" : "Older version"}
        </Badge>
        {v.status === "draft" && (
          <Link href={`${base}/versions/${v.id}`} className={buttonVariants({ size: "sm" })}>
            <PencilRulerIcon aria-hidden />
            Edit layout
          </Link>
        )}
      </div>
      {data.fields.length === 0 ? (
        <p className="rounded-lg border p-6 text-sm text-muted-foreground">This version has no fields yet.</p>
      ) : (
        <FormPreview pages={data.pages} fields={data.fields} />
      )}
    </div>
  );
}
