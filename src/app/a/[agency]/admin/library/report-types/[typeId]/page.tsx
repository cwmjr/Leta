import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { listReportTypes } from "@/lib/scenarios/store";
import { requireMembership } from "@/lib/tenant/guards";
import { deleteReportType, draftReportType, saveReportType, setReportTypeArchived } from "../actions";
import { ReportTypeEditor } from "../report-type-forms";

export const metadata: Metadata = { title: "Report type" };
export const maxDuration = 300;

type Props = PageProps<"/a/[agency]/admin/library/report-types/[typeId]">;

export default function ReportTypePage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, typeId } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const type = (await listReportTypes(agency.id)).find((t) => t.id === typeId);
  if (!type) notFound();
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/a/${slug}/admin/library/report-types`} className="text-muted-foreground hover:underline">
          ← Report types
        </Link>
      </p>
      <PageHeader title={type.name} description={type.archived_at ? "Archived. New scenarios can't use it." : "Trainees write in these sections and see what they're scored on."} />
      <div className="space-y-8">
        <ReportTypeEditor
          initial={{ name: type.name, description: type.description, sections: type.sections, criteria: type.criteria }}
          save={saveReportType.bind(null, slug, type.id)}
          draft={isAiConfigured() ? draftReportType.bind(null, slug) : undefined}
        />
        <section className="flex flex-wrap gap-2 border-t pt-6" aria-label="Archive or delete">
          <ConfirmActionButton label={type.archived_at ? "Restore" : "Archive"} action={setReportTypeArchived.bind(null, slug, type.id, !type.archived_at)}>
            {type.archived_at ? "Restore" : "Archive"}
          </ConfirmActionButton>
          <ConfirmActionButton label="Delete" variant="ghost" action={deleteReportType.bind(null, slug, type.id)} confirm="Delete this report type? Scenarios that use it keep their own copy.">
            Delete
          </ConfirmActionButton>
        </section>
      </div>
    </>
  );
}
