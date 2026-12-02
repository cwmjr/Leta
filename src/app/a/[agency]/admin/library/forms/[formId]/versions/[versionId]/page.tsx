import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requireMembership } from "@/lib/tenant/guards";
import { getForm, getVersionWithFields } from "@/lib/library/forms";
import { publishVersion, saveLayout } from "../../../actions";
import { LayoutEditor } from "./layout-editor";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Edit form layout" };

export default function EditVersionPage({ params }: PageProps<"/a/[agency]/admin/library/forms/[formId]/versions/[versionId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EditVersionPageContent params={params} />
    </Suspense>
  );
}

async function EditVersionPageContent({ params }: Pick<PageProps<"/a/[agency]/admin/library/forms/[formId]/versions/[versionId]">, "params">) {
  const { agency: slug, formId, versionId } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const [form, data] = await Promise.all([getForm(agency.id, formId), getVersionWithFields(agency.id, formId, versionId)]);
  if (!form || !data) notFound();

  const base = `/a/${slug}/admin/library/forms/${form.id}`;
  if (data.version.status !== "draft") redirect(`${base}/versions/${versionId}/preview`);

  return (
    <LayoutEditor
      pages={data.pages}
      initialFields={data.fields}
      formHref={base}
      previewHref={`${base}/versions/${versionId}/preview`}
      title={`${form.name} · draft v${data.version.version_no}`}
      save={saveLayout.bind(null, slug, form.id, versionId)}
      publish={publishVersion.bind(null, slug, form.id, versionId)}
    />
  );
}
