import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowRightIcon, PencilIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { nowIso } from "@/lib/time";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { Materials } from "@/components/scenario/materials";
import { ReviewProvider, type ReviewInfo } from "@/components/scenario/review-context";
import { LessonsToRevisit, ReviewSummary } from "@/components/scenario/review-summary";
import { Results } from "@/components/scenario/results";
import { ReviewersGuide } from "@/components/scenario/reviewers-guide";
import { PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { toClock } from "@/lib/clock";
import { citableSources } from "@/lib/learn/library";
import { memberModules } from "@/lib/learn/store";
import { reviewQueue, reviewState } from "@/lib/scenarios/review";
import { getGrade, getReview, getScenario, getScenarioKeys, getScenarioVersion, getSubmission, listComments, listHandedIn, listReviewLessons, listPairings, listScenarioSources, listScores, listSubmissions, peopleNames } from "@/lib/scenarios/store";
import { loadTeaching } from "@/lib/scenarios/teaching";
import { scenarioLibrary, scenarioVideo } from "@/lib/scenarios/workspace";
import { requireMembership } from "@/lib/tenant/guards";
import { collectWork, scoreWorkNow } from "../../test/actions";
import { reopenReview } from "../actions";
import { ReviewDesk } from "./review-desk";

export const metadata: Metadata = { title: "Review work" };
// Scoring with AI can take a minute.
export const maxDuration = 120;

type Props = PageProps<"/a/[agency]/review/[submissionId]">;

export default function ReviewWorkPage(props: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: Props) {
  const { agency: slug, submissionId } = await params;
  const { v } = await searchParams;
  const { agency, user, membership } = await requireMembership(slug, ["admin", "fto"]);
  const submission = await getSubmission(agency.id, submissionId);
  const isAdmin = membership.role === "admin";
  if (submission.user_id === user.id) redirect(`/a/${slug}/test/work/${submission.id}`);
  const [row, handIns, version, trainee, submissions, pairings] = await Promise.all([
    getScenario(agency.id, submission.scenario_id),
    listHandedIn(agency.id, submission.id),
    getScenarioVersion(agency.id, submission.version_id),
    peopleNames([submission.user_id]),
    listSubmissions(agency.id),
    isAdmin ? listPairings(agency.id) : Promise.resolve(new Map<string, string[]>()),
  ]);
  // What else is waiting for this reviewer, in the order the Review page lists it.
  const waiting = reviewQueue(submissions.filter((s) => s.user_id !== user.id), pairings, isAdmin ? { userId: user.id } : null, Date.parse(nowIso())).mine.filter((s) => s.id !== submission.id);
  if (!version) notFound();
  const name = trainee.get(submission.user_id) ?? "A trainee";
  const here = `/a/${slug}/review/${submission.id}`;
  const shown = handIns.find((h) => String(h.version_no) === v) ?? handIns[0];
  const isLatest = shown === handIns[0];
  const state = reviewState(submission);
  const shared = submission.results === "immediate";

  const header = (
    <>
      <p className="mb-2 text-sm">
        <Link href={submission.assignment_id ? `/a/${slug}/review` : `/a/${slug}/trainees/${submission.user_id}`} className="text-muted-foreground hover:underline">
          ← {submission.assignment_id ? "Review" : name}
        </Link>
      </p>
      <PageHeader
        title={`${name}: ${row.title}`}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {shown ? (
              <span>
                Handed in <LocalDate value={shown.submitted_at} time />
              </span>
            ) : (
              <span>Still working on it</span>
            )}
            {submission.attempt_no > 1 && <span>· try {submission.attempt_no}</span>}
            {shown?.late && <Badge variant="outline">Late</Badge>}
            {submission.released_at && <Badge variant="secondary">{shared ? "Review sent" : "Approved"}</Badge>}
          </span>
        }
        actions={
          <>
          {waiting.length > 0 && (
            <Link href={`/a/${slug}/review/${waiting[0].id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Next one ({waiting.length} waiting)
              <ArrowRightIcon aria-hidden />
            </Link>
          )}
          {submission.released_at &&
          isLatest && (
            <ConfirmActionButton
              label="Change the review"
              action={reopenReview.bind(null, slug, submission.id, shown.id)}
              confirm={shared ? "Change your review? Your comments are hidden until you send it again." : "Change the review? The results are hidden from the trainee until you approve it again."}
            >
              <PencilIcon aria-hidden />
              Change the review
            </ConfirmActionButton>
          )}
          </>
        }
      />
      {handIns.length > 1 && (
        <nav aria-label="Hand-ins" className="mb-6 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {handIns.map((h, i) => (
            <Link key={h.id} href={i === 0 ? here : `${here}?v=${h.version_no}`} aria-current={h === shown ? "page" : undefined} className={h === shown ? "font-medium" : "text-muted-foreground underline"}>
              {i === 0 ? "Latest" : h.version_no === 1 ? "First time" : `Time ${h.version_no}`}
            </Link>
          ))}
        </nav>
      )}
      {state === "returned" && (
        <div className="mb-6 flex max-w-4xl flex-wrap items-center gap-3 rounded-lg bg-muted px-4 py-3 text-sm">
          <p className="min-w-60 flex-1">
            Sent back <LocalDate value={submission.returned_at!} />. {name} can change it and hand it in again. This is what they handed in before.
          </p>
          <ConfirmActionButton label="Hand in for them" action={collectWork.bind(null, slug, submission.id)} confirm={`Hand in what ${name} has changed so far? They can't go on with it afterwards.`}>
            Hand in for them
          </ConfirmActionButton>
        </div>
      )}
      {!isLatest && shown && <p className="mb-6 max-w-4xl rounded-lg bg-muted px-4 py-3 text-sm">This is an earlier hand-in, with the review it got. Scores and comments on it can&apos;t be changed any more.</p>}
    </>
  );
  if (!shown) {
    return (
      <>
        {header}
        <p className="rounded-lg bg-muted px-4 py-3 text-sm">You can read the work once it&apos;s handed in.</p>
      </>
    );
  }

  const { keys } = await getScenarioKeys(agency.id, version.id);
  const scenario = { content: version.content, keys };
  const before = handIns[handIns.indexOf(shown) + 1];
  const [grade, scores, comments, review, lessons, scoresBefore, library, video, sources] = await Promise.all([
    getGrade(agency.id, shown.id),
    listScores(agency.id, shown.id),
    listComments(agency.id, shown.id),
    getReview(agency.id, shown.id),
    listReviewLessons(agency.id, shown.id),
    before ? listScores(agency.id, before.id) : [],
    scenarioLibrary(agency.id, scenario, shown.work),
    scenarioVideo({ agencyId: agency.id, userId: user.id, purpose: "review", submissionId: submission.id }, version.content.media),
    listScenarioSources(agency.id, version.id).then((s) => citableSources(agency.id, s)),
  ]);
  const people = await peopleNames([user.id, review?.decided_by ?? null, ...scores.map((s) => s.reviewed_by), ...comments.map((c) => c.created_by)]);
  const info: Omit<ReviewInfo, "desk" | "comments"> = {
    people: Object.fromEntries(people),
    previous: before ? { work: before.work, scores: scoresBefore } : null,
    pdf: { base: `/a/${slug}/test/work/${submission.id}/forms/`, query: `?v=${shown.version_no}` },
  };

  const background = (
    <div className="space-y-3">
      {keys.guide.trim() && (
        <details className="rounded-xl border">
          <summary className="cursor-pointer px-4 py-3 font-medium">What the law and policy call for</summary>
          <div className="border-t p-4">
            <ReviewersGuide slug={slug} guide={keys.guide} sources={sources} />
          </div>
        </details>
      )}
      <details className="rounded-xl border">
        <summary className="cursor-pointer px-4 py-3 font-medium">The call</summary>
        <div className="space-y-4 border-t p-4">
          <Materials content={version.content} video={video} notes={shown.work.notes} />
          {version.content.media && keys.timeline.length > 0 && (
            <section aria-label="Timeline" className="space-y-1 text-sm">
              <h3 className="font-medium">What happens when</h3>
              <ul className="space-y-1">
                {keys.timeline.map((t) => (
                  <li key={t.id}>
                    <span className="text-muted-foreground tabular-nums">{toClock(t.at)}</span> {t.text}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </details>
    </div>
  );
  const scoreAgain = isLatest && submission.status === "submitted" && !submission.released_at && (
    <ConfirmActionButton label="Score it again" variant="ghost" className="mt-8" action={scoreWorkNow.bind(null, slug, submission.id, true)} confirm={grade ? "Check this against the answers again, and ask AI again? Scores and comments from a person are kept." : undefined}>
      {grade ? "Score it again" : "Score it now"}
    </ConfirmActionButton>
  );

  if (!grade) {
    return (
      <>
        {header}
        <div className="max-w-4xl space-y-6">
          <p className="rounded-lg bg-muted px-4 py-3 text-sm">This hasn&apos;t been scored yet. If it was only just handed in, give it a minute and reload the page.</p>
          {background}
          {scoreAgain}
        </div>
      </>
    );
  }
  if (isLatest && submission.status === "submitted" && !submission.released_at) {
    const [teaching, learn] = await Promise.all([loadTeaching(agency.id, row.id, scenario), memberModules(agency.id, submission.user_id)]);
    return (
      <>
        {header}
        <ReviewDesk
          key={shown.id}
          slug={slug}
          submissionId={submission.id}
          versionId={shown.id}
          scenario={scenario}
          work={shown.work}
          forms={library.forms}
          scores={scores}
          comments={comments}
          lessons={lessons}
          summary={review?.summary ?? ""}
          feedback={grade.feedback}
          info={info}
          canReturn={!shared}
          teaching={teaching}
          allLessons={learn.modules.flatMap((m) => m.lessons.map((l) => ({ id: l.id, title: l.title, module: m.module.title })))}
        >
          {background}
        </ReviewDesk>
        {scoreAgain}
      </>
    );
  }
  return (
    <>
      {header}
      <div className="max-w-4xl space-y-8">
        {review?.decision && (
          <ReviewSummary summary={review.summary} by={people.get(review.decided_by ?? "") ?? null}>
            {lessons.length > 0 && <LessonsToRevisit slug={slug} lessons={lessons} title="Lessons to go back to" />}
          </ReviewSummary>
        )}
        {background}
        <ReviewProvider value={{ ...info, desk: null, comments }}>
          <Results scenario={scenario} work={shown.work} scores={scores} feedback={shared ? grade.feedback : {}} forms={library.forms} />
        </ReviewProvider>
      </div>
    </>
  );
}
