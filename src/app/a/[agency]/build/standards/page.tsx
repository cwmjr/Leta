import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronRightIcon } from "lucide-react";
import { DocumentList, LISTED_DOCUMENT, type ListedDocument } from "@/components/build/document-list";
import { StepCard, StepPage } from "@/components/build/step-page";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { DEFAULT_REPORTS } from "@/lib/build/steps";
import { REPORT_TEMPLATES } from "@/lib/scenarios/report-templates";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { deleteDocument, indexDocumentNow, recordDocument, updateDocument } from "../../admin/library/documents/actions";
import { buildReportType } from "../actions";
import { UploadAndSetUp } from "../policy/policy-upload";
import { ReportTypeButtons } from "./report-buttons";

export const metadata: Metadata = { title: "Report Standards" };
// Each report type is worked out from the manual by AI.
export const maxDuration = 300;

export default function StandardsStepPage({ params }: PageProps<"/a/[agency]/build/standards">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

type ReportTypeRow = { id: string; name: string; sections: unknown[]; criteria: unknown[] };

async function Content({ params }: Pick<PageProps<"/a/[agency]/build/standards">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const [{ data: manuals }, { data: types }] = await Promise.all([
    supabase.from("standards_documents").select(LISTED_DOCUMENT).eq("agency_id", agency.id).eq("doc_type", "report_manual").order("created_at"),
    supabase.from("report_types").select("id, name, sections, criteria").eq("agency_id", agency.id).is("archived_at", null).order("name"),
  ]);
  const built = (types ?? []) as ReportTypeRow[];
  const have = new Set(built.map((t) => t.name.toLowerCase()));
  const more = REPORT_TEMPLATES.filter((t) => t.id !== "plain" && !have.has(t.name.toLowerCase())).map((t) => ({ id: t.id, name: t.name }));
  const build = buildReportType.bind(null, slug);
  // Built one per request once the manual is read, so each gets the time it needs.
  const defaults = DEFAULT_REPORTS.filter((id) => more.some((t) => t.id === id));

  return (
    <StepPage agencyId={agency.id} slug={slug} current="standards" description="Upload your report-writing manual. AI uses it to set up each kind of report you write, and what each is scored on.">
      <StepCard
        id="manual-title"
        title="Upload Your Report-Writing Manual"
        note={isAiConfigured() ? "Once it's read, AI sets up your incident, arrest and supplemental reports from it. You can add other kinds below." : "AI isn't connected yet, so report types start from ready-made templates you can change."}
      >
        <UploadAndSetUp
          agencyId={agency.id}
          docType="report_manual"
          label="Upload and set up reports"
          record={recordDocument.bind(null, slug)}
          index={indexDocumentNow.bind(null, slug)}
          ai={defaults.length ? { doing: "Setting up your reports…", steps: defaults.map((id) => build.bind(null, id)) } : undefined}
        />
        <DocumentList documents={(manuals ?? []) as ListedDocument[]} edit={updateDocument.bind(null, slug)} remove={deleteDocument.bind(null, slug)} removing="The report types set up from it stay." empty="No report manual uploaded yet." />
      </StepCard>

      <StepCard id="types-title" title="Your Report Types" note="Each report's sections, and what trainees are scored on when they write it. Open one to change it.">
        {built.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-5 text-sm text-muted-foreground">None yet. Upload your manual above, or add them below.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {built.map((t) => (
              <li key={t.id}>
                <Link href={`/a/${slug}/admin/library/report-types/${t.id}`} className="flex items-center gap-3 px-3 py-2.5 hover:bg-accent/40">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{t.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {t.sections.length} {t.sections.length === 1 ? "section" : "sections"} · scored on {t.criteria.length} {t.criteria.length === 1 ? "thing" : "things"}
                    </span>
                  </span>
                  <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {more.length > 0 && (
          <div className="space-y-2 pt-1">
            <p className="text-sm font-medium">Add another kind of report</p>
            <ReportTypeButtons templates={more} build={build} />
          </div>
        )}
      </StepCard>
    </StepPage>
  );
}
