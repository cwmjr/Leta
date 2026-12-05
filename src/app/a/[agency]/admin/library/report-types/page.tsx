import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronRightIcon, NotebookPenIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { listReportTypes } from "@/lib/scenarios/store";
import { requireMembership } from "@/lib/tenant/guards";
import { createReportType } from "./actions";
import { NewReportTypeForm } from "./report-type-forms";

export const metadata: Metadata = { title: "Report types" };

export default function ReportTypesPage({ params }: PageProps<"/a/[agency]/admin/library/report-types">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<PageProps<"/a/[agency]/admin/library/report-types">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const types = await listReportTypes(agency.id);
  return (
    <>
      <PageHeader title="Report types" description="The reports your officers write, with their sections and what each is scored on. Scenarios start from these." />
      <div className="space-y-6">
        <NewReportTypeForm create={createReportType.bind(null, slug)} />
        {types.length === 0 ? (
          <EmptyState icon={NotebookPenIcon} title="No report types yet">
            For example: incident report, arrest report, supplemental report, or search warrant affidavit. Without one, scenarios ask for a plain narrative.
          </EmptyState>
        ) : (
          <ul className="divide-y rounded-xl border">
            {types.map((t) => (
              <li key={t.id}>
                <Link href={`/a/${slug}/admin/library/report-types/${t.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50">
                  <NotebookPenIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{t.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {t.sections.length} {t.sections.length === 1 ? "section" : "sections"} · {t.criteria.reduce((n, c) => n + c.points, 0)} points
                    </p>
                  </div>
                  {t.archived_at && <Badge variant="outline">Archived</Badge>}
                  <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
