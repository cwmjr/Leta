import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { buttonVariants } from "@/components/ui/button";
import { StepCard, StepPage } from "@/components/build/step-page";
import { SourceRow } from "@/components/law/library-views";
import { AddLawSourceForm } from "@/components/law/law-source-forms";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { lawPaths } from "@/lib/law/paths";
import { listLawSources } from "@/lib/law/queries";
import { listTrainingCases, listTrainingStatutes } from "@/lib/law/training";
import { jurisdictionName } from "@/lib/law/types";
import { requireMembership } from "@/lib/tenant/guards";
import { addByCitation, addCase, addStatutes, suggestForTraining } from "../../admin/library/(law)/training-set/actions";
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

async function Content({ params }: Pick<PageProps<"/a/[agency]/build/laws">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const [sources, statutes, cases] = await Promise.all([listLawSources(agency), listTrainingStatutes(agency.id), listTrainingCases(agency.id)]);
  const paths = lawPaths(slug);
  // The shared library's code for the agency's state comes first; whatever the agency added of its own after it.
  const shared = sources.filter((s) => s.agency_id === null && !s.archived_at);
  const stateCode = shared.filter((s) => s.jurisdiction === agency.state);
  const own = sources.filter((s) => s.agency_id === agency.id && !s.archived_at);
  const place = agency.state ? jurisdictionName(agency.state) : "Your state";
  const chosen = [
    ...statutes.map((s) => ({ id: s.law_section_id, title: `${s.section.citation} ${s.section.heading}`.trim(), href: `/a/${slug}/admin/library/training-set/${s.law_section_id}` })),
    ...cases.map((c) => ({ id: c.case_id, title: c.caseLaw.name, href: paths.case(c.case_id) })),
  ];

  return (
    <StepPage agencyId={agency.id} slug={slug} current="laws" description="Choose the statutes and cases your trainees learn and are tested on. Lessons, tests and the tutor use only these.">
      <StepCard
        id="code-title"
        title={stateCode.length ? `${place}'s Code Is Ready` : `${place}'s Code`}
        note={stateCode.length ? "It's in Elassan's shared library. Open it to tick the sections you train on, or let AI suggest them below." : `${place}'s code isn't in Elassan's shared library yet. Upload it here and it's read into sections, or ask us to add it.`}
      >
        {shared.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {[...stateCode, ...shared.filter((s) => !stateCode.includes(s))].map((s) => (
              <SourceRow key={s.id} source={s} href={paths.source(s.id)} />
            ))}
          </ul>
        )}
        {own.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {own.map((s) => (
              <SourceRow key={s.id} source={s} href={paths.source(s.id)} />
            ))}
          </ul>
        )}
        {stateCode.length ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">Add city ordinances or other law of your own</summary>
            <div className="mt-3">
              <AddLawSourceForm slug={slug} agencyId={agency.id} defaults={{ level: "municipal", jurisdiction: agency.state ?? undefined }} />
            </div>
          </details>
        ) : (
          <AddLawSourceForm slug={slug} agencyId={agency.id} defaults={{ level: "state", jurisdiction: agency.state ?? undefined }} />
        )}
      </StepCard>

      <StepCard id="choose-title" title="Choose What You Train On" note={isAiConfigured() ? "Describe what you train on and AI suggests sections and cases to tick, or paste citations you already know." : "Paste the citations you train on."}>
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {isAiConfigured() && <SuggestForm suggest={suggestForTraining.bind(null, slug)} addStatutes={addStatutes.bind(null, slug)} addCase={addCase.bind(null, slug)} />}
          <PasteCitationsForm addByCitation={addByCitation.bind(null, slug)} addStatutes={addStatutes.bind(null, slug)} />
        </div>
      </StepCard>

      <StepCard id="chosen-title" title={chosen.length ? `Chosen So Far: ${statutes.length} ${statutes.length === 1 ? "Statute" : "Statutes"}, ${cases.length} ${cases.length === 1 ? "Case" : "Cases"}` : "Chosen So Far"}>
        {chosen.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-5 text-sm text-muted-foreground">Nothing yet. Tick sections in the code above, or use AI or citations.</p>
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
              {chosen.length > SHOWN ? `See all ${chosen.length}` : "See them all"}, and check what AI drafted for each
            </Link>
          </>
        )}
      </StepCard>
    </StepPage>
  );
}
