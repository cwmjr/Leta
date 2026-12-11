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
import { ReviewProvider } from "@/components/scenario/review-context";
import { LessonsToRevisit, ReviewSummary } from "@/components/scenario/review-summary";
import type { Db } from "@/lib/law/owner";
import { memberProgress } from "@/lib/learn/store";
import type { Scenario } from "@/lib/scenarios/content";
import { suggestLessons } from "@/lib/scenarios/remedy";
import { returnedComments } from "@/lib/scenarios/review";
import { workNames } from "@/lib/scenarios/score";
import { getGrade, getReview, getScenario, getSubmission, listComments, listHandedIn, listReviewLessons, listScores, peopleNames } from "@/lib/scenarios/store";
import { loadTeaching } from "@/lib/scenarios/teaching";
import type { Submission } from "@/lib/scenarios/types";
import { loadScenario, loadWorkspace, scenarioLibrary, scenarioVideo, withoutGuidance } from "@/lib/scenarios/workspace";
import { createAdminClient } from "@/lib/supabase/admin";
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
          <Link href={submission.status === "submitted" ? `/a/${slug}/results` : `/a/${slug}`} className="text-muted-foreground hover:underline">
            {submission.status === "submitted" ? "← Results" : "← Home"}
          </Link>
        </p>
      )}
      <PageHeader title={row.title} description={[submission.attempt_no > 1 && `Try ${submission.attempt_no}`, working && submission.returned_at && "Back for changes"].filter(Boolean).join(" · ") || undefined} />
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

/** What the reviewer said about work that came back, with the lessons they chose. */
async function returnedWith({ agency, user }: AgencyContext, submission: Submission, scenario: Scenario) {
  const [last] = submission.returned_at ? await listHandedIn(agency.id, submission.id) : [];
  if (!last) return undefined;
  const db = createAdminClient() as unknown as Db;
  const [review, comments, lessons, progress, library, scores] = await Promise.all([
    getReview(agency.id, last.id),
    listComments(agency.id, last.id),
    listReviewLessons(agency.id, last.id),
    memberProgress(agency.id, user.id),
    scenarioLibrary(agency.id, scenario, last.work, db),
    // Only the reviewer's words are taken from these. The scores and answers next to them stay here.
    listScores(agency.id, last.id, db),
  ]);
  const by = (await peopleNames([review?.decided_by ?? null])).get(review?.decided_by ?? "") ?? null;
  return {
    summary: (
      <ReviewSummary summary={review?.summary ?? ""} by={by}>
        <p className="text-sm text-muted-foreground">Change what you need to and hand it in again. The book is open this time, and there&apos;s no time limit.</p>
        <LessonsToRevisit slug={agency.slug} lessons={lessons.map((l) => ({ ...l, done: progress.completed.has(l.lesson_id) }))} title="Start Here" />
      </ReviewSummary>
    ),
    comments: returnedComments(scenario.content.tasks, last.work, await workNames(agency.id, last.work, library), comments, scores),
  };
}

async function Working({ ctx, submission }: { ctx: AgencyContext; submission: Submission }) {
  const { agency, user } = ctx;
  // The answers are only used here to work out what there is to choose from. They don't leave the server.
  const scenario = await loadScenario(agency.id, submission.version_id);
  const [library, video, returned] = await Promise.all([
    loadWorkspace(agency.id, scenario, { formsMode: submission.forms_mode, libraryOpen: submission.library_open }, submission.work),
    scenarioVideo({ agencyId: agency.id, userId: user.id, purpose: "test", submissionId: submission.id }, scenario.content.media),
    returnedWith(ctx, submission, scenario),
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
      returned={returned}
      handInLabel={returned ? "Submit revision" : undefined}
    />
  );
}

async function HandedIn({ ctx: { agency, user }, submission }: { ctx: AgencyContext; submission: Submission }) {
  const visible = submission.results === "immediate" || submission.released_at !== null;
  const handIns = await listHandedIn(agency.id, submission.id);
  const handedIn = handIns[0];
  const first = handIns.length > 1 ? handIns.at(-1) : undefined;
  if (!visible || !handedIn) {
    return (
      <EmptyState icon={HourglassIcon} title="Submitted, Awaiting Review">
        <p>
          {handedIn && (
            <>
              Handed in <LocalDate value={handedIn.submitted_at} time />
              {handedIn.late && ", after it was due"}.{" "}
            </>
          )}
          Your feedback will appear under Results when your reviewer sends it back.
        </p>
      </EmptyState>
    );
  }
  const grade = await getGrade(agency.id, handedIn.id);
  if (!grade) return submission.results === "immediate" ? <ScoreItNow score={scoreWorkNow.bind(null, agency.slug, submission.id)} /> : <EmptyState icon={HourglassIcon} title="Not Scored Yet">Ask your FTO or an admin to score it.</EmptyState>;
  // The trainee may see the answers from here on.
  const scenario = await loadScenario(agency.id, submission.version_id);
  const immediate = submission.results === "immediate";
  const [scores, library, video, review, comments, chosen, progress, firstGrade] = await Promise.all([
    listScores(agency.id, handedIn.id),
    scenarioLibrary(agency.id, scenario, handedIn.work),
    scenarioVideo({ agencyId: agency.id, userId: user.id, purpose: "test", submissionId: submission.id }, scenario.content.media),
    getReview(agency.id, handedIn.id),
    listComments(agency.id, handedIn.id),
    listReviewLessons(agency.id, handedIn.id),
    memberProgress(agency.id, user.id),
    first ? getGrade(agency.id, first.id) : null,
  ]);
  const people = await peopleNames([review?.decided_by ?? null, ...scores.map((s) => s.reviewed_by), ...comments.map((c) => c.created_by)]);
  // Nobody has to look at practice, so what to go back to is worked out from the scores.
  const teaching = immediate && !review?.decision ? await loadTeaching(agency.id, submission.scenario_id, scenario) : null;
  const suggested = teaching ? suggestLessons(scenario, scores, teaching.objectives, teaching.lessons).map((l) => ({ ...l, lesson_id: l.id })) : [];
  const lessons = [...chosen, ...suggested].map((l) => ({ ...l, done: progress.completed.has(l.lesson_id) }));
  return (
    <div className="max-w-4xl space-y-8">
      {review?.decision ? (
        <ReviewSummary summary={review.summary} by={people.get(review.decided_by ?? "") ?? null}>
          {lessons.length > 0 && <LessonsToRevisit slug={agency.slug} lessons={lessons} />}
        </ReviewSummary>
      ) : (
        <LessonsToRevisit slug={agency.slug} lessons={lessons} title="Worth Revisiting" />
      )}
      {/* Work that went back before all of it was scored has no score to compare with. */}
      {firstGrade?.percent != null && firstGrade.waiting === 0 && <p className="text-sm text-muted-foreground">The first time you handed this in, it came to {Math.round(firstGrade.percent)}%.</p>}
      <ReviewProvider value={{ desk: null, comments, people: Object.fromEntries(people), previous: null, pdf: { base: `/a/${agency.slug}/test/work/${submission.id}/forms/`, query: `?v=${handedIn.version_no}` } }}>
        <Results scenario={scenario} work={handedIn.work} scores={scores} feedback={immediate ? grade.feedback : {}} forms={library.forms} />
      </ReviewProvider>
      <details className="rounded-xl border">
        <summary className="cursor-pointer px-4 py-3 font-medium">The Call</summary>
        <div className="border-t p-4">
          <Materials content={scenario.content} video={video} notes={handedIn.work.notes} />
        </div>
      </details>
      <p className="text-xs text-muted-foreground">Training use only. It isn&apos;t legal advice: check with your agency&apos;s legal advisor or prosecutor about a real case.</p>
    </div>
  );
}
