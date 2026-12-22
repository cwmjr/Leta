import Link from "next/link";
import { ArchiveIcon, ArchiveRestoreIcon, BookMarkedIcon, ExternalLinkIcon, GavelIcon, RefreshCwIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { isAiConfigured } from "@/lib/ai/gateway";
import { formatUsd } from "@/lib/ai/models";
import { getMonthSpend } from "@/lib/ai/usage";
import { deleteCase, deleteLawSource, readCase, readLawSource, setCaseArchived, setLawSourceArchived } from "@/lib/law/actions";
import { isCourtListenerConfigured } from "@/lib/law/courtlistener";
import { loadOpinionText } from "@/lib/law/ingest-case";
import { placeName } from "@/lib/law/places";
import { lawPaths } from "@/lib/law/paths";
import { getCase, getLawSource, listCases, listLawSources, listSections } from "@/lib/law/queries";
import { LAW_LEVEL_LABELS, caseCitation, jurisdictionName, type CaseLaw, type LawSource } from "@/lib/law/types";
import { createClient } from "@/lib/supabase/server";
import type { Agency, ActionState } from "@/lib/types";
import { notFound } from "next/navigation";
import { ReadBadge, ReadNote, ReviewBadge, TreatmentBadge } from "./badges";
import { AddCaseForm, CaseBriefEditor, EditCaseDialog, TreatmentForm } from "./case-forms";
import { BulkLawUpload } from "./bulk-law-upload";
import { AddLawSourceForm, EditLawSourceDialog, NewVersionDialog } from "./law-source-forms";
import { OpinionText } from "./law-text";
import { SectionOutline } from "./section-outline";

// Pages of the legal library, shared by the platform's library (agency null) and each agency's.
// In an agency, shared law is listed too but only platform admins can change it.

type Scope = { agency: Agency | null; slug: string | null };
type Training = { sectionIds: string[]; caseIds: string[] };

const formatDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-US", { dateStyle: "medium" });

/** What the platform has spent on AI for the shared library this month; agencies have their own budgets. */
async function SharedLibrarySpend() {
  return <p className="text-sm text-muted-foreground">AI for the shared library this month: {formatUsd(await getMonthSpend(null))}</p>;
}

export function SourceRow({ source, href, actions }: { source: LawSource; href: string; actions?: React.ReactNode }) {
  return (
    <li className="space-y-1 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <Link href={href} className="font-medium hover:underline">
            {source.title}
          </Link>
          <p className="text-xs text-muted-foreground">
            {placeName(source)}
            {source.level !== "federal" && source.level !== "state" && ` · ${LAW_LEVEL_LABELS[source.level]}`}
            {source.version_label && ` · ${source.version_label}`}
            {source.effective_on && ` · current through ${formatDate(source.effective_on)}`}
          </p>
        </div>
        {source.archived_at && <Badge variant="secondary">Archived</Badge>}
        <ReadBadge status={source.ingest_status} ready={`${source.section_count.toLocaleString("en-US")} section${source.section_count === 1 ? "" : "s"}`} />
        {actions}
      </div>
      <ReadNote status={source.ingest_status} message={source.ingest_error} />
    </li>
  );
}

export async function LawSourcesView({ agency, slug }: Scope) {
  const sources = await listLawSources(agency);
  const paths = lawPaths(slug);
  const own = sources.filter((s) => s.agency_id === (agency?.id ?? null));
  const shared = agency ? sources.filter((s) => s.agency_id === null && !s.archived_at) : [];
  return (
    <>
      <PageHeader
        title={agency ? "Law" : "Shared law"}
        description={
          agency
            ? "Statutes your trainees can be taught and tested on. Open one to choose the sections you train on."
            : "State law reaches every agency in the state; a city's or county's reaches the agencies there. Upload each code once; agencies choose the sections they train on."
        }
        actions={!agency && <SharedLibrarySpend />}
      />
      <div className="space-y-8">
        {agency && (
          <section className="space-y-2" aria-labelledby="shared-law">
            <h2 id="shared-law" className="text-sm font-medium text-muted-foreground">
              Shared Library{agency.state ? ` · ${jurisdictionName(agency.state)} and Federal` : " · Federal"}
            </h2>
            {!agency.state && <p className="text-sm text-muted-foreground">Your agency&apos;s state isn&apos;t set, so only federal law shows. Ask a platform admin to set it.</p>}
            {shared.length === 0 ? (
              <p className="rounded-xl border border-dashed px-4 py-6 text-sm text-muted-foreground">
                Nothing here yet. A platform admin uploads shared law; you can add your own below in the meantime.
              </p>
            ) : (
              <ul className="divide-y rounded-xl border">
                {shared.map((s) => (
                  <SourceRow key={s.id} source={s} href={paths.source(s.id)} />
                ))}
              </ul>
            )}
          </section>
        )}
        <section className="space-y-4" aria-labelledby="own-law">
          {agency && (
            <h2 id="own-law" className="text-sm font-medium text-muted-foreground">
              Your Agency&apos;s Own Law · Private
            </h2>
          )}
          {own.length > 0 ? (
            <ul className="divide-y rounded-xl border">
              {own.map((s) => (
                <SourceRow key={s.id} source={s} href={paths.source(s.id)} />
              ))}
            </ul>
          ) : (
            !agency && (
              <EmptyState icon={BookMarkedIcon} title="No Shared Law Yet">
                Start with the criminal code and traffic code of a state your agencies are in.
              </EmptyState>
            )
          )}
          <BulkLawUpload slug={slug} agencyId={agency?.id ?? null} />
          <AddLawSourceForm
            slug={slug}
            agencyId={agency?.id ?? null}
            defaults={agency ? { level: "municipal", jurisdiction: agency.state ?? undefined, county: agency.county, city: agency.city } : { level: "state" }}
          />
        </section>
      </div>
    </>
  );
}

export async function LawSourceView({ agency, slug, id, training, addToTraining }: Scope & { id: string; training?: Training; addToTraining?: (ids: string[]) => Promise<ActionState> }) {
  const source = await getLawSource(id);
  if (source.agency_id !== null && source.agency_id !== agency?.id) notFound();
  const editable = source.agency_id === (agency?.id ?? null);
  const sections = await listSections(source.id);
  const paths = lawPaths(slug);
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={paths.law} className="text-muted-foreground hover:underline">
          ← {agency ? "Law" : "Shared law"}
        </Link>
      </p>
      <PageHeader
        title={source.title}
        description={[
          placeName(source),
          source.agency_id ? "private to your agency" : agency ? "shared library" : null,
          source.version_label,
          source.effective_on && `current through ${formatDate(source.effective_on)}`,
          source.file_name,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          editable && (
            <div className="flex flex-wrap gap-2">
              <EditLawSourceDialog slug={slug} source={source} />
              <NewVersionDialog slug={slug} agencyId={source.agency_id} source={source} />
              <ConfirmActionButton label="Read the file again" action={readLawSource.bind(null, slug, source.id)}>
                <RefreshCwIcon aria-hidden />
                {source.ingest_status === "ready" ? "Read again" : "Read file"}
              </ConfirmActionButton>
              <ConfirmActionButton label={source.archived_at ? "Restore" : "Archive"} action={setLawSourceArchived.bind(null, slug, source.id, !source.archived_at)}>
                {source.archived_at ? <ArchiveRestoreIcon aria-hidden /> : <ArchiveIcon aria-hidden />}
                {source.archived_at ? "Restore" : "Archive"}
              </ConfirmActionButton>
              <ConfirmActionButton label={`Delete ${source.title}`} confirm={`Delete "${source.title}" and All Its Sections?`} action={deleteLawSource.bind(null, slug, source.id)} />
            </div>
          )
        }
      />
      <div className="space-y-4">
        {(source.ingest_status !== "ready" || source.ingest_error) && (
          <div className="flex flex-wrap items-center gap-3">
            <ReadBadge status={source.ingest_status} ready="Read" />
            <ReadNote status={source.ingest_status} message={source.ingest_error} />
          </div>
        )}
        {sections.length > 0 ? (
          <SectionOutline
            sections={sections}
            hrefBase={agency ? `/a/${slug}/law/sections` : `${paths.source(source.id)}/sections`}
            training={training && addToTraining && !source.archived_at ? { selectedIds: training.sectionIds, add: addToTraining } : undefined}
          />
        ) : (
          <EmptyState icon={BookMarkedIcon} title="No Sections Yet">
            {editable ? "Read the file to split it into sections." : "The platform admin hasn't finished adding this code."}
          </EmptyState>
        )}
      </div>
    </>
  );
}

function CaseRow({ c, href, inTraining }: { c: CaseLaw; href: string; inTraining?: boolean }) {
  return (
    <li className="space-y-1 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <Link href={href} className="font-medium hover:underline">
            {c.name}
          </Link>
          <p className="text-xs text-muted-foreground">
            {[caseCitation(c), c.court, c.topics.slice(0, 3).join(", ")].filter(Boolean).join(" · ")}
          </p>
        </div>
        {inTraining && <Badge variant="outline">In training</Badge>}
        {c.archived_at && <Badge variant="secondary">Archived</Badge>}
        {c.ingest_status === "ready" ? <ReviewBadge status={c.summary_status} what="Brief" /> : <ReadBadge status={c.ingest_status} ready="Read" />}
        <TreatmentBadge treatment={c.treatment} />
      </div>
      {c.ingest_status === "failed" && <ReadNote status={c.ingest_status} message={c.ingest_error} />}
    </li>
  );
}

export async function CasesView({ agency, slug, training }: Scope & { training?: Training }) {
  const cases = await listCases(agency);
  const paths = lawPaths(slug);
  const own = cases.filter((c) => c.agency_id === (agency?.id ?? null));
  const shared = agency ? cases.filter((c) => c.agency_id === null && !c.archived_at) : [];
  const selected = new Set(training?.caseIds ?? []);
  return (
    <>
      <PageHeader
        title={agency ? "Cases" : "Shared cases"}
        description={
          agency
            ? "Court decisions your trainees can be taught and tested on. Open one to add it to your training set."
            : "Court decisions every agency in the jurisdiction can use. Verify each brief and check whether the case is still good law."
        }
        actions={!agency && <SharedLibrarySpend />}
      />
      <div className="space-y-8">
        {agency && (
          <section className="space-y-2" aria-labelledby="shared-cases">
            <h2 id="shared-cases" className="text-sm font-medium text-muted-foreground">
              Shared Library{agency.state ? ` · ${jurisdictionName(agency.state)} and Federal` : " · Federal"}
            </h2>
            {shared.length === 0 ? (
              <p className="rounded-xl border border-dashed px-4 py-6 text-sm text-muted-foreground">No shared cases for your jurisdiction yet. You can add your own below.</p>
            ) : (
              <ul className="divide-y rounded-xl border">
                {shared.map((c) => (
                  <CaseRow key={c.id} c={c} href={paths.case(c.id)} inTraining={selected.has(c.id)} />
                ))}
              </ul>
            )}
          </section>
        )}
        <section className="space-y-4" aria-labelledby="own-cases">
          {agency && (
            <h2 id="own-cases" className="text-sm font-medium text-muted-foreground">
              Added by Your Agency · Private
            </h2>
          )}
          {own.length > 0 ? (
            <ul className="divide-y rounded-xl border">
              {own.map((c) => (
                <CaseRow key={c.id} c={c} href={paths.case(c.id)} inTraining={selected.has(c.id)} />
              ))}
            </ul>
          ) : (
            !agency && (
              <EmptyState icon={GavelIcon} title="No Shared Cases Yet">
                Start with the cases every officer is taught, such as the ones on stops, frisks, searches and use of force.
              </EmptyState>
            )
          )}
          <AddCaseForm slug={slug} agencyId={agency?.id ?? null} jurisdiction={agency?.state ?? "US"} courtListener={isCourtListenerConfigured()} />
        </section>
      </div>
    </>
  );
}

export async function CaseView({ agency, slug, id, trainingPanel }: Scope & { id: string; trainingPanel?: React.ReactNode }) {
  const c = await getCase(id);
  if (c.agency_id !== null && c.agency_id !== agency?.id) notFound();
  const editable = c.agency_id === (agency?.id ?? null);
  const opinion = await loadOpinionText(await createClient(), c.id);
  const paths = lawPaths(slug);
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={paths.cases} className="text-muted-foreground hover:underline">
          ← {agency ? "Cases" : "Shared cases"}
        </Link>
      </p>
      <PageHeader
        title={c.name}
        description={[caseCitation(c), c.court, c.agency_id ? "private to your agency" : agency ? "shared library" : null].filter(Boolean).join(" · ")}
        actions={
          editable && (
            <div className="flex flex-wrap gap-2">
              <EditCaseDialog slug={slug} caseLaw={c} />
              <ConfirmActionButton label="Read the opinion again" action={readCase.bind(null, slug, c.id)}>
                <RefreshCwIcon aria-hidden />
                {c.ingest_status === "ready" ? "Read again" : "Read opinion"}
              </ConfirmActionButton>
              <ConfirmActionButton label={c.archived_at ? "Restore" : "Archive"} action={setCaseArchived.bind(null, slug, c.id, !c.archived_at)}>
                {c.archived_at ? <ArchiveRestoreIcon aria-hidden /> : <ArchiveIcon aria-hidden />}
                {c.archived_at ? "Restore" : "Archive"}
              </ConfirmActionButton>
              <ConfirmActionButton label={`Delete ${c.name}`} confirm={`Delete ${c.name} from This Library?`} action={deleteCase.bind(null, slug, c.id)} />
            </div>
          )
        }
      />
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <ReviewBadge status={c.summary_status} what="Brief" />
          <TreatmentBadge treatment={c.treatment} />
          {c.source_url && (
            <a href={c.source_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:underline">
              CourtListener <ExternalLinkIcon className="size-3" aria-hidden />
            </a>
          )}
          <ReadNote status={c.ingest_status} message={c.ingest_error} />
        </div>
        {trainingPanel}
        {editable ? (
          <>
            <CaseBriefEditor key={JSON.stringify([c.summary, c.holding, c.topics, c.rules])} slug={slug} caseLaw={c} opinion={opinion} aiReady={isAiConfigured()} />
            <TreatmentForm slug={slug} caseLaw={c} />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            This case is in the shared library, so a platform admin keeps its brief and treatment.{" "}
            <Link href={`/a/${slug}/law/cases/${c.id}`} className="underline">
              See it the way trainees do
            </Link>
            .
          </p>
        )}
        {opinion && (
          <details className="rounded-xl border p-4">
            <summary className="cursor-pointer font-medium">Full Opinion</summary>
            <div className="pt-4">
              <OpinionText text={opinion} />
            </div>
          </details>
        )}
      </div>
    </>
  );
}
