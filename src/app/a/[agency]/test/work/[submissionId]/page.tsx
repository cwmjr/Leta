import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { HourglassIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { Materials } from "@/components/scenario/materials";
import { Results } from "@/components/scenario/results";
import { getGrade, getHandedIn, getScenario, getSubmission, listScores } from "@/lib/scenarios/store";
import type { Submission } from "@/lib/scenarios/types";
import { loadScenario, loadWorkspace, scenarioLibrary, scenarioVideo, withoutGuidance } from "@/lib/scenarios/workspace";
import { requireMembership, type AgencyContext } from "@/lib/tenant/guards";
import { hasPassed, nowIso } from "@/lib/time";
import { handInWork, loadTestForm, saveWork, scoreWorkNow } from "../../actions";
import { ScoreItNow, TestWorkspace, TimeIsUp } from "./work-client";

export const metadata: Metadata = { title: "Scenario" };
// AI can take a minute to read the written parts.
export const maxDuration = 120;

type Props = PageProps<"/a/[agency]/test/work/[submissionId]">;

export default function WorkPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, submissionId } = await params;
  const ctx = await requireMembership(slug);
  const submission = await getSubmission(ctx.agency.id, submissionId);
  // Staff read other people's work under Review.
  if (submission.user_id !== ctx.user.id) redirect(`/a/${slug}/review/${submission.id}`);
  const row = await getScenario(ctx.agency.id, submission.scenario_id);
  const working = submission.status === "in_progress" && !hasPassed(submission.deadline_at);
  return (
    <>
      {!working && (
        <p className="mb-2 text-sm">
          <Link href={`/a/${slug}/test`} className="text-muted-foreground hover:underline">
            ← Test
          </Link>
        </p>
      )}
      <PageHeader title={row.title} description={submission.attempt_no > 1 ? `Try ${submission.attempt_no}` : undefined} />
      {working ? (
        <Working ctx={ctx} submission={submission} />
      ) : submission.status === "in_progress" ? (
        <TimeIsUp handIn={handInWork.bind(null, slug, submission.id, null, 0)} />
      ) : (
        <HandedIn ctx={ctx} submission={submission} />
      )}
    </>
  );
}

async function Working({ ctx: { agency, user }, submission }: { ctx: AgencyContext; submission: Submission }) {
  // The answers are only used here to work out what there is to choose from. They don't leave the server.
  const scenario = await loadScenario(agency.id, submission.version_id);
  const [library, video] = await Promise.all([
    loadWorkspace(agency.id, scenario, { formsMode: submission.forms_mode, libraryOpen: submission.library_open }, submission.work),
    scenarioVideo({ agencyId: agency.id, userId: user.id, purpose: "test", submissionId: submission.id }, scenario.content.media),
  ]);
  return (
    <TestWorkspace
      key={submission.id}
      content={submission.library_open ? scenario.content : withoutGuidance(scenario.content)}
      library={library}
      video={video}
      initial={submission.work}
      rev={submission.work_rev}
      clock={submission.deadline_at ? { deadline: submission.deadline_at, now: nowIso() } : null}
      save={saveWork.bind(null, agency.slug, submission.id)}
      handIn={handInWork.bind(null, agency.slug, submission.id)}
      loadForm={loadTestForm.bind(null, agency.slug, submission.id)}
    />
  );
}

async function HandedIn({ ctx: { agency, user }, submission }: { ctx: AgencyContext; submission: Submission }) {
  const visible = submission.results === "immediate" || submission.released_at !== null;
  const handedIn = await getHandedIn(agency.id, submission.id);
  if (!visible || !handedIn) {
    return (
      <EmptyState icon={HourglassIcon} title="Handed in">
        <p>
          {handedIn && (
            <>
              Handed in <LocalDate value={handedIn.submitted_at} time />
              {handedIn.late && ", after it was due"}.{" "}
            </>
          )}
          You&apos;ll see your results here once your FTO or an admin has gone through them.
        </p>
      </EmptyState>
    );
  }
  const grade = await getGrade(agency.id, handedIn.id);
  if (!grade) return submission.results === "immediate" ? <ScoreItNow score={scoreWorkNow.bind(null, agency.slug, submission.id)} /> : <EmptyState icon={HourglassIcon} title="Not scored yet">Ask your FTO or an admin to score it.</EmptyState>;
  // The trainee may see the answers from here on.
  const scenario = await loadScenario(agency.id, submission.version_id);
  const [scores, library, video] = await Promise.all([
    listScores(agency.id, handedIn.id),
    scenarioLibrary(agency.id, scenario, handedIn.work),
    scenarioVideo({ agencyId: agency.id, userId: user.id, purpose: "test", submissionId: submission.id }, scenario.content.media),
  ]);
  return (
    <div className="max-w-4xl space-y-8">
      <Results scenario={scenario} work={handedIn.work} scores={scores} feedback={grade.feedback} forms={library.forms} />
      <details className="rounded-xl border">
        <summary className="cursor-pointer px-4 py-3 font-medium">The call</summary>
        <div className="border-t p-4">
          <Materials content={scenario.content} video={video} notes={handedIn.work.notes} />
        </div>
      </details>
      <p className="text-xs text-muted-foreground">Training use only. It isn&apos;t legal advice: check with your agency&apos;s legal advisor or prosecutor about a real case.</p>
    </div>
  );
}
