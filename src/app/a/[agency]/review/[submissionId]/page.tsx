import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { Materials } from "@/components/scenario/materials";
import { Results } from "@/components/scenario/results";
import { ReviewersGuide } from "@/components/scenario/reviewers-guide";
import { PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { toClock } from "@/lib/clock";
import { citableSources } from "@/lib/learn/library";
import { getGrade, getHandedIn, getScenario, getScenarioKeys, getScenarioVersion, getSubmission, listScenarioSources, listScores } from "@/lib/scenarios/store";
import { scenarioLibrary, scenarioVideo } from "@/lib/scenarios/workspace";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { releaseResults, scoreWorkNow } from "../../test/actions";

export const metadata: Metadata = { title: "Review work" };
export const maxDuration = 120;

type Props = PageProps<"/a/[agency]/review/[submissionId]">;

export default function ReviewWorkPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, submissionId } = await params;
  const { agency, user } = await requireMembership(slug, ["admin", "fto"]);
  const submission = await getSubmission(agency.id, submissionId);
  if (submission.user_id === user.id) redirect(`/a/${slug}/test/work/${submission.id}`);
  const [row, handedIn, version] = await Promise.all([getScenario(agency.id, submission.scenario_id), getHandedIn(agency.id, submission.id), getScenarioVersion(agency.id, submission.version_id)]);
  if (!version) notFound();
  const supabase = await createClient();
  const { data: person } = await supabase.from("profiles").select("full_name, email").eq("id", submission.user_id).maybeSingle();
  const name = person?.full_name || person?.email || "A trainee";

  const header = (
    <>
      <p className="mb-2 text-sm">
        <Link href={submission.assignment_id ? `/a/${slug}/test/assignments/${submission.assignment_id}` : `/a/${slug}/trainees/${submission.user_id}`} className="text-muted-foreground hover:underline">
          ← {submission.assignment_id ? "Assignment" : name}
        </Link>
      </p>
      <PageHeader
        title={`${name}: ${row.title}`}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {handedIn ? (
              <span>
                Handed in <LocalDate value={handedIn.submitted_at} time />
              </span>
            ) : (
              <span>Still working on it</span>
            )}
            {submission.attempt_no > 1 && <span>· try {submission.attempt_no}</span>}
            {handedIn?.late && <Badge variant="outline">Late</Badge>}
          </span>
        }
        actions={
          handedIn &&
          submission.results === "after_review" &&
          (submission.released_at ? (
            <ConfirmActionButton label="Hide the results again" action={releaseResults.bind(null, slug, submission.id, false)}>
              <EyeOffIcon aria-hidden />
              Hide the results again
            </ConfirmActionButton>
          ) : (
            <ConfirmActionButton label="Show the trainee" variant="default" action={releaseResults.bind(null, slug, submission.id, true)} confirm={`Show ${name} these results? They'll see the answers too.`}>
              <EyeIcon aria-hidden />
              Show the trainee
            </ConfirmActionButton>
          ))
        }
      />
    </>
  );
  if (!handedIn) {
    return (
      <>
        {header}
        <p className="rounded-lg bg-muted px-4 py-3 text-sm">You can read the work once it&apos;s handed in.</p>
      </>
    );
  }

  const { keys } = await getScenarioKeys(agency.id, version.id);
  const scenario = { content: version.content, keys };
  const [grade, scores, library, video, sources] = await Promise.all([
    getGrade(agency.id, handedIn.id),
    listScores(agency.id, handedIn.id),
    scenarioLibrary(agency.id, scenario, handedIn.work),
    scenarioVideo({ agencyId: agency.id, userId: user.id, purpose: "review", submissionId: submission.id }, version.content.media),
    listScenarioSources(agency.id, version.id).then((s) => citableSources(agency.id, s)),
  ]);
  const waiting = scores.filter((s) => s.status === "review").length;

  return (
    <>
      {header}
      <div className="max-w-4xl space-y-8">
        {keys.guide.trim() && (
          <details className="rounded-xl border" open>
            <summary className="cursor-pointer px-4 py-3 font-medium">What the law and policy call for</summary>
            <div className="border-t p-4">
              <ReviewersGuide slug={slug} guide={keys.guide} sources={sources} />
            </div>
          </details>
        )}
        {grade ? (
          <>
            {waiting > 0 && <p className="rounded-lg bg-muted px-4 py-3 text-sm">The written parts below marked as waiting aren&apos;t in the score yet. Scoring them here comes with the next phase of LETA; until then, compare them with what&apos;s expected.</p>}
            <Results scenario={scenario} work={handedIn.work} scores={scores} feedback={grade.feedback} forms={library.forms} />
          </>
        ) : (
          <p className="rounded-lg bg-muted px-4 py-3 text-sm">This hasn&apos;t been scored yet.</p>
        )}
        <details className="rounded-xl border">
          <summary className="cursor-pointer px-4 py-3 font-medium">The call</summary>
          <div className="space-y-4 border-t p-4">
            <Materials content={version.content} video={video} notes={handedIn.work.notes} />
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
        <ConfirmActionButton label="Score it again" variant="ghost" action={scoreWorkNow.bind(null, slug, submission.id, true)} confirm={grade ? "Score this again against the same answers? Scores a person gave are kept." : undefined}>
          {grade ? "Score it again" : "Score it now"}
        </ConfirmActionButton>
      </div>
    </>
  );
}
