import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AlertTriangleIcon } from "lucide-react";
import { ReviewBadge } from "@/components/law/badges";
import { LawText } from "@/components/law/law-text";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { getSection } from "@/lib/law/queries";
import { elementsTextChanged, getTrainingStatute } from "@/lib/law/training";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { copySharedElements, draftElementsWithAi, saveElements } from "../actions";
import { ElementsEditor } from "./elements-editor";

export const metadata: Metadata = { title: "Elements" };
export const maxDuration = 300;

type Props = PageProps<"/a/[agency]/admin/library/training-set/[sectionId]">;

export default function TrainingStatutePage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, sectionId } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const section = await getSection(sectionId);
  const training = await getTrainingStatute(agency.id, section.id);
  if (!training) notFound();

  const supabase = await createClient();
  const { data: shared } = section.agency_id === null ? await supabase.rpc("verified_elements_elsewhere", { p_agency_id: agency.id, p_law_section_id: section.id }) : { data: [] };
  const offered = (shared as { elements: unknown[]; degrees: unknown[] }[] | null)?.[0];
  const changed = elementsTextChanged(training, section.body_hash);

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/a/${slug}/admin/library/training-set`} className="text-muted-foreground hover:underline">
          ← Training set
        </Link>
      </p>
      <PageHeader
        title={`${section.citation}${section.heading ? ` ${section.heading}` : ""}`}
        description={[section.source.title, ...section.path].join(" › ")}
        actions={<ReviewBadge status={training.elements_status} what="Elements" />}
      />
      {(changed || section.removed_at) && (
        <p role="alert" className="mb-6 flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          {section.removed_at
            ? "The latest version of this code no longer has this section. Check whether it was repealed or renumbered, then remove it from your training set."
            : "The statute's text changed after these elements were written. Check them against the current text, then verify them again."}
        </p>
      )}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section aria-labelledby="text-title" className="lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:self-start lg:overflow-y-auto">
          <h2 id="text-title" className="mb-3 font-medium">
            Text of the section
          </h2>
          <LawText body={section.body} />
        </section>
        <ElementsEditor
          // A new draft replaces what's being edited; typing doesn't change these.
          key={JSON.stringify([training.elements, training.degrees])}
          body={section.body}
          elements={training.elements}
          degrees={training.degrees}
          note={training.note}
          drafted={training.elements_status === "draft"}
          verified={training.elements_status === "verified"}
          aiReady={isAiConfigured()}
          sharedAvailable={offered ? offered.elements.length + offered.degrees.length > 0 : false}
          save={saveElements.bind(null, slug, section.id)}
          draft={draftElementsWithAi.bind(null, slug, [section.id], true)}
          copyShared={copySharedElements.bind(null, slug, section.id)}
        />
      </div>
    </>
  );
}
