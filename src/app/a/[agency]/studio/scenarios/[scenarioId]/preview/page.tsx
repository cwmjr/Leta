import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import type { Scenario } from "@/lib/scenarios/content";
import { getScenario, getScenarioDraft, getScenarioKeys, getScenarioVersion } from "@/lib/scenarios/store";
import type { FormsMode } from "@/lib/scenarios/types";
import { loadWorkspace, scenarioLibrary, scenarioVideo } from "@/lib/scenarios/workspace";
import { requireMembership } from "@/lib/tenant/guards";
import { loadPreviewForm, scorePreview } from "../../actions";
import { ScenarioPreview } from "./scenario-preview";

export const metadata: Metadata = { title: "Try the scenario" };
export const maxDuration = 120;

type Props = PageProps<"/a/[agency]/studio/scenarios/[scenarioId]/preview">;

export default function ScenarioPreviewPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

/** The scenario as trainees get it, from the draft if there is one. Nothing done here is recorded. */
async function Content({ params, searchParams }: Props) {
  const { agency: slug, scenarioId } = await params;
  const { agency, user } = await requireMembership(slug, ["admin", "fto"]);
  const mode: FormsMode = (await searchParams).forms === "shown" ? "shown" : "identify";
  const row = await getScenario(agency.id, scenarioId);
  const version = (await getScenarioDraft(agency.id, row.id)) ?? (row.current_version_id ? await getScenarioVersion(agency.id, row.current_version_id) : null);
  if (!version) notFound();
  const scenario: Scenario = { content: version.content, keys: (await getScenarioKeys(agency.id, version.id)).keys };
  const [library, video, answers] = await Promise.all([
    loadWorkspace(agency.id, scenario, { formsMode: mode, libraryOpen: true }, { tasks: {}, notes: [] }),
    scenarioVideo({ agencyId: agency.id, userId: user.id, purpose: "studio" }, version.content.media),
    scenarioLibrary(agency.id, scenario),
  ]);
  const here = `/a/${slug}/studio/scenarios/${row.id}`;
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={here} className="text-muted-foreground hover:underline">
          ← Back to editing
        </Link>
      </p>
      <PageHeader title={row.title} />
      <div className="mb-4 space-y-1 rounded-lg bg-muted px-4 py-3 text-sm">
        <p>This is how trainees will see it. Do as much as you like and hand it in to see how it&apos;s scored. Nothing is recorded.</p>
        {version.content.tasks.some((t) => t.type === "forms") && (
          <p>
            {mode === "identify" ? "Here the trainee works out which forms are needed. " : "Here the trainee is shown the forms. "}
            <Link href={mode === "identify" ? `${here}/preview?forms=shown` : `${here}/preview`} className="underline">
              {mode === "identify" ? "Show the forms instead" : "Let them work it out instead"}
            </Link>
          </p>
        )}
      </div>
      <ScenarioPreview
        // Saving a draft changes it, so start afresh with each version of it.
        key={`${version.id}-${version.updated_at}-${mode}`}
        content={version.content}
        library={library}
        video={video}
        answerForms={answers.forms}
        score={scorePreview.bind(null, slug, version.id)}
        loadForm={loadPreviewForm.bind(null, slug)}
      />
    </>
  );
}
