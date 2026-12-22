import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { StepCard, StepPage } from "@/components/build/step-page";
import { SourceRow } from "@/components/law/library-views";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { BulkLawUpload } from "@/components/law/bulk-law-upload";
import { AddLawSourceForm } from "@/components/law/law-source-forms";
import { PlaceForm } from "@/components/law/place-form";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { lawPaths } from "@/lib/law/paths";
import { placeName } from "@/lib/law/places";
import { listLawSources } from "@/lib/law/queries";
import { listTrainingCases, listTrainingStatutes } from "@/lib/law/training";
import { jurisdictionName, type LawSource } from "@/lib/law/types";
import { requireMembership } from "@/lib/tenant/guards";
import { updateAgencyPlace } from "../../admin/settings/actions";
import { addByCitation, addCase, addStatutes, addWholeSource, suggestForTraining } from "../../admin/library/(law)/training-set/actions";
import { PasteCitationsForm, SuggestForm } from "../../admin/library/(law)/training-set/add-forms";

export const metadata: Metadata = { title: "Laws" };
// AI suggesting sections searches the whole code.
export const maxDuration = 300;

export default function LawsStepPage({ params }: PageProps<"/a/[agency]/build/laws">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

const SHOWN = 8;
/** A book with more sections than this is worth a second thought before training on all of it. */
const MANY = 300;

async function Content({ params }: Pick<PageProps<"/a/[agency]/build/laws">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const [sources, statutes, cases] = await Promise.all([listLawSources(agency), listTrainingStatutes(agency.id), listTrainingCases(agency.id)]);
  const paths = lawPaths(slug);
  const shared = sources.filter((s) => s.agency_id === null && !s.archived_at && s.ingest_status === "ready");
  const own = sources.filter((s) => s.agency_id === agency.id && !s.archived_at);
  const place = placeName({ jurisdiction: agency.state, county: agency.county, city: agency.city });
  const located = !!agency.state && !!(agency.county || agency.city);
  const trainedOn = (id: string) => statutes.filter((s) => s.section.source.id === id).length;
  const groups = [
    { title: "State Law", law: shared.filter((s) => s.level === "state"), none: agency.state ? `${jurisdictionName(agency.state)}'s code isn't in the bank yet. Upload it below, or ask us to add it.` : "Say where you are first." },
    { title: "Local Law", law: shared.filter((s) => s.level === "municipal" || s.level === "county"), none: located ? `No ordinances for ${agency.city || agency.county} in the bank yet. Upload them below.` : "Add your county or city above to see its ordinances." },
    { title: "Federal Law", law: shared.filter((s) => s.level === "federal"), none: null },
  ];
  const chosen = [
    ...statutes.map((s) => ({ id: s.law_section_id, title: `${s.section.citation} ${s.section.heading}`.trim(), href: `/a/${slug}/admin/library/training-set/${s.law_section_id}` })),
    ...cases.map((c) => ({ id: c.case_id, title: c.caseLaw.name, href: paths.case(c.case_id) })),
  ];

  return (
    <StepPage agencyId={agency.id} slug={slug} current="laws" description="Choose the statutes and cases your trainees learn and are tested on. Lessons, tests and the tutor use only these.">
      <StepCard id="place-title" title={located ? `Where You Are: ${place}` : "Where You Are"} note={located ? undefined : "This decides which state, county and city law you're offered."}>
        {located ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">Change</summary>
            <div className="mt-3">
              <PlaceForm place={agency} action={updateAgencyPlace.bind(null, slug)} />
            </div>
          </details>
        ) : (
          <PlaceForm place={agency} action={updateAgencyPlace.bind(null, slug)} />
        )}
      </StepCard>

      <StepCard id="bank-title" title="Choose from the Law Bank" note="Law that's ready to use. Train on a whole book, or open it and tick the titles, chapters or sections you want.">
        {groups.map(
          (g) =>
            (g.law.length > 0 || g.none) && (
              <div key={g.title} className="space-y-2">
                <h3 className="text-sm font-medium text-muted-foreground">{g.title}</h3>
                {g.law.length > 0 ? (
                  <ul className="divide-y rounded-lg border">
                    {g.law.map((s) => (
                      <SourceRow key={s.id} source={s} href={paths.source(s.id)} actions={<Choose slug={slug} source={s} href={paths.source(s.id)} chosen={trainedOn(s.id)} />} />
                    ))}
                  </ul>
                ) : (
                  <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">{g.none}</p>
                )}
              </div>
            ),
        )}
      </StepCard>

      <StepCard id="add-title" title="Add Law That's Missing" note="City ordinances, a parish code, or a state title that isn't in the bank. It's private to your agency.">
        <BulkLawUpload slug={slug} agencyId={agency.id} />
        {own.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {own.map((s) => (
              <SourceRow key={s.id} source={s} href={paths.source(s.id)} actions={s.ingest_status === "ready" && <Choose slug={slug} source={s} href={paths.source(s.id)} chosen={trainedOn(s.id)} />} />
            ))}
          </ul>
        )}
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Paste text, or fill in the details yourself</summary>
          <div className="mt-3">
            <AddLawSourceForm slug={slug} agencyId={agency.id} defaults={{ level: agency.city || !agency.county ? "municipal" : "county", jurisdiction: agency.state ?? undefined, county: agency.county, city: agency.city }} />
          </div>
        </details>
      </StepCard>

      <StepCard id="choose-title" title="Find Specific Laws" note={isAiConfigured() ? "Describe what you train on and Elassan suggests sections and cases to tick, or paste citations you already know." : "Paste the citations you train on."}>
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {isAiConfigured() && <SuggestForm suggest={suggestForTraining.bind(null, slug)} addStatutes={addStatutes.bind(null, slug)} addCase={addCase.bind(null, slug)} />}
          <PasteCitationsForm addByCitation={addByCitation.bind(null, slug)} addStatutes={addStatutes.bind(null, slug)} />
        </div>
      </StepCard>

      <StepCard id="chosen-title" title={chosen.length ? `Chosen So Far: ${statutes.length} ${statutes.length === 1 ? "Statute" : "Statutes"}, ${cases.length} ${cases.length === 1 ? "Case" : "Cases"}` : "Chosen So Far"}>
        {chosen.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-5 text-sm text-muted-foreground">Nothing yet. Choose from the bank or your own law above, or use suggestions or citations.</p>
        ) : (
          <>
            <ul className="divide-y rounded-lg border">
              {chosen.slice(0, SHOWN).map((c) => (
                <li key={c.id}>
                  <Link href={c.href} className="block truncate px-3 py-2 text-sm hover:bg-accent/40">
                    {c.title}
                  </Link>
                </li>
              ))}
            </ul>
            <Link href={`/a/${slug}/admin/library/training-set`} className={buttonVariants({ variant: "outline" })}>
              {chosen.length > SHOWN ? `See all ${chosen.length}` : "See them all"}, and check what was drafted for each
            </Link>
          </>
        )}
      </StepCard>
    </StepPage>
  );
}

/** Picks a whole book for training, or goes to where its sections are ticked. */
function Choose({ slug, source, href, chosen }: { slug: string; source: LawSource; href: string; chosen: number }) {
  const all = source.section_count > 0 && chosen >= source.section_count;
  const count = source.section_count.toLocaleString("en-US");
  return (
    <div className="flex flex-wrap items-center gap-2">
      {chosen > 0 && <Badge variant="outline">{all ? "All in training" : `${chosen.toLocaleString("en-US")} in training`}</Badge>}
      <Link href={href} className={buttonVariants({ variant: "outline", size: "sm" })}>
        Choose sections
      </Link>
      {!all && source.section_count > 0 && (
        <ConfirmActionButton
          label="Train on all"
          confirm={source.section_count > MANY ? `Train on All ${count} Sections? Lessons are better when you choose only the parts your officers enforce. You can take any of them out later.` : undefined}
          action={addWholeSource.bind(null, slug, source.id)}
        >
          Train on all
        </ConfirmActionButton>
      )}
    </div>
  );
}
