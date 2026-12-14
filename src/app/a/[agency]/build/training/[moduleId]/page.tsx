import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeftIcon, ChevronRightIcon, EyeIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { StepCard } from "@/components/build/step-page";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { availableTasks } from "@/lib/build/store";
import { listCheckOverview } from "@/lib/compliance/store";
import { PARTS, PART_LABELS, mergeRecipes, readRecipe, tasksFor, type Part as LessonPart } from "@/lib/learn/recipe";
import { getModule, getStaffKeys, listDrafts, listLessons, mayPublish } from "@/lib/learn/store";
import { getScenarioKeys, listReportTypes } from "@/lib/scenarios/store";
import { createClient } from "@/lib/supabase/server";
import { requireBuilder } from "@/lib/tenant/guards";
import { cn } from "@/lib/utils";
import { publishLessonDraft, setModuleStatus, writeLessonWithAi } from "../../../studio/actions";
import { checkLatest } from "../../../studio/compliance/actions";
import { planScenariosWithAi, writeScenarioWithAi } from "../../../studio/scenarios/actions";
import { publishTestDraft } from "../../actions";
import { TopicActions, type Part, type PartState } from "./topic-actions";

export const metadata: Metadata = { title: "Topic" };
// Writing, checking and publishing each part is a request of its own, and can take minutes.
export const maxDuration = 300;

type Props = PageProps<"/a/[agency]/build/training/[moduleId]">;

export default function TopicPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

const STATE: Record<PartState, { label: string; className: string }> = {
  live: { label: "Published", className: "bg-done text-white" },
  changed: { label: "Changes to publish", className: "bg-next-fill text-amber-950" },
  draft: { label: "Ready to read", className: "bg-next-fill text-amber-950" },
  unwritten: { label: "Not written yet", className: "bg-muted text-muted-foreground" },
};

/** A topic: its lessons and its test, each to open and read, and the one thing to do next with them. */
async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, moduleId } = await params;
  const { agency, membership } = await requireBuilder(slug);
  const topic = await getModule(agency.id, moduleId);
  const supabase = await createClient();
  const [lessons, { data: testRows }, checks, reportTypes, tasks] = await Promise.all([
    listLessons(agency.id, topic.id),
    supabase.from("scenarios").select("id, title, current_version_id").eq("agency_id", agency.id).eq("module_id", topic.id).is("archived_at", null).order("created_at"),
    listCheckOverview(agency.id),
    listReportTypes(agency.id),
    availableTasks(agency.id),
  ]);
  const own = lessons.filter((l) => !l.archived_at);
  const tests = (testRows ?? []) as { id: string; title: string; current_version_id: string | null }[];
  const [drafts, { data: testDrafts }] = await Promise.all([
    listDrafts(agency.id, own.map((l) => l.id)),
    tests.length ? supabase.from("scenario_versions").select("id, scenario_id, content").eq("agency_id", agency.id).eq("status", "draft").in("scenario_id", tests.map((t) => t.id)) : { data: [] },
  ]);
  const testDraftRows = (testDrafts ?? []) as { id: string; scenario_id: string; content: { tasks?: unknown[] } }[];
  const testDraft = new Map(testDraftRows.map((d) => [d.scenario_id, (d.content?.tasks ?? []).length]));
  const stateOf = (live: boolean, draftSize: number | undefined): PartState => (draftSize ? (live ? "changed" : "draft") : live ? "live" : "unwritten");
  const serious = (id: string) => Math.max(0, ...checks.filter((c) => c.content_id === id).map((c) => c.high));

  const lessonParts: Part[] = own.map((l) => ({ id: l.id, title: l.title, state: stateOf(l.current_version_id !== null, drafts.get(l.id)?.blocks.length) }));
  const testParts: Part[] = tests.map((t) => ({ id: t.id, title: t.title, state: stateOf(t.current_version_id !== null, testDraft.get(t.id)) }));
  // What AI noticed while writing each draft, and what its check found that isn't serious, to read before publishing.
  const waiting = (
    await Promise.all([
      ...lessonParts.map(async (p) => ({ ...p, href: `/a/${slug}/studio/lessons/${p.id}`, notes: drafts.has(p.id) ? (await getStaffKeys(agency.id, drafts.get(p.id)!.id)).reviewNotes : [] })),
      ...testParts.map(async (p) => {
        const draft = testDraftRows.find((d) => d.scenario_id === p.id);
        return { ...p, href: `/a/${slug}/studio/scenarios/${p.id}`, notes: draft ? (await getScenarioKeys(agency.id, draft.id)).reviewNotes : [] };
      }),
    ])
  )
    .map((p) => {
      const check = checks.find((c) => c.content_id === p.id && c.version_status === "draft");
      return { ...p, found: (check?.high ?? 0) + (check?.medium ?? 0) + (check?.low ?? 0) };
    })
    .filter((p) => (p.state === "draft" || p.state === "changed") && (p.notes.length > 0 || p.found > 0));
  // What went in the lessons decides what a test on them asks. One made another way may be tested on anything.
  const recipe = mergeRecipes(own.map((l) => readRecipe(l.brief)));
  const parts: LessonPart[] = recipe?.parts ?? [...PARTS];
  const reports = reportTypes.filter((t) => !t.archived_at);
  const report = parts.includes("report") ? (reports.find((t) => t.name === recipe?.report) ?? reports[0]) : undefined;
  const base = `/a/${slug}`;
  const assign = `${base}/test/assignments/new?module=${topic.id}${tests[0] ? `&scenario=${tests[0].id}` : ""}`;

  const row = (part: Part, href: string, preview: string | null) => {
    const flagged = serious(part.id);
    return (
      <li key={part.id} className="flex flex-wrap items-center gap-3 px-3 py-3">
        <Link href={href} className="min-w-56 flex-1 font-medium hover:underline">
          {part.title}
        </Link>
        {flagged > 0 && <Badge variant="destructive">{flagged === 1 ? "1 serious finding" : `${flagged} serious findings`}</Badge>}
        <Badge className={cn("border-transparent", STATE[part.state].className)}>{STATE[part.state].label}</Badge>
        {preview && part.state !== "unwritten" && (
          <Link href={preview} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            <EyeIcon aria-hidden />
            Try it
          </Link>
        )}
        <Link href={href} className={buttonVariants({ variant: "outline", size: "sm" })}>
          Open
          <ChevronRightIcon aria-hidden />
        </Link>
      </li>
    );
  };

  return (
    <>
      <p className="mb-3 text-sm">
        <Link href={`${base}/build/training`} className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground hover:underline">
          <ArrowLeftIcon className="size-4" aria-hidden />
          Lessons and tests
        </Link>
      </p>
      <PageHeader title={topic.title} description={topic.description || undefined} />
      {recipe && (
        <ul aria-label="What goes in it" className="-mt-2 mb-6 flex flex-wrap gap-1.5">
          {recipe.parts.map((p) => (
            <li key={p}>
              <Badge variant="secondary">{PART_LABELS[p]}</Badge>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-6">
        <StepCard id="next-title" title="Next">
          <TopicActions
            moduleId={topic.id}
            modulePublished={topic.status === "published"}
            lessons={lessonParts}
            tests={testParts}
            canPublish={mayPublish(agency, membership.role)}
            aiReady={isAiConfigured()}
            assignHref={assign}
            newTest={{ intent: `${topic.title}. ${topic.description}`.slice(0, 1_000), tasks: tasksFor(parts, tasks), reportTypeId: report?.id ?? null }}
            writeLesson={writeLessonWithAi.bind(null, slug)}
            writeTest={writeScenarioWithAi.bind(null, slug)}
            check={async (kind: "lesson" | "scenario", id: string, why: "written" | "publish") => {
              "use server";
              return checkLatest(slug, kind, id, why);
            }}
            publishLesson={publishLessonDraft.bind(null, slug)}
            publishTest={publishTestDraft.bind(null, slug)}
            publishModule={setModuleStatus.bind(null, slug, topic.id, "published")}
            planTest={planScenariosWithAi.bind(null, slug)}
          />
        </StepCard>

        {waiting.length > 0 && (
          <StepCard id="waiting-title" title="Read Before You Publish">
            <ul className="space-y-4">
              {waiting.map((p) => (
                <li key={p.id} className="space-y-2 rounded-lg border border-next-fill p-4 text-sm">
                  <p className="font-medium">{p.title}</p>
                  {p.notes.length > 0 && (
                    <ul className="list-disc space-y-1 pl-5">
                      {p.notes.map((n) => (
                        <li key={n}>{n}</li>
                      ))}
                    </ul>
                  )}
                  {p.found > 0 && (
                    <p>
                      The check against your law and policy found {p.found === 1 ? "1 thing" : `${p.found} things`} to look at.{" "}
                      <Link href={p.href} className="font-medium underline">
                        See {p.found === 1 ? "it" : "them"}
                      </Link>
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </StepCard>
        )}

        <StepCard id="lessons-title" title={own.length === 1 ? "Lesson" : `Lessons (${own.length})`} note={own.length === 1 ? "Open it to read it and change anything." : "Open one to read it and change anything. Trainees take them in this order."}>
          {own.length === 0 ? (
            <p className="text-sm text-muted-foreground">No lessons yet.</p>
          ) : (
            <ol className="divide-y rounded-lg border">{lessonParts.map((l) => row(l, `${base}/studio/lessons/${l.id}`, `${base}/studio/lessons/${l.id}/preview`))}</ol>
          )}
        </StepCard>

        <StepCard id="test-title" title="Test" note="What trainees work through after the lessons. Try it as a trainee would before you publish it.">
          {tests.length === 0 ? (
            <p className="text-sm text-muted-foreground">None. Trainees can be assigned the {own.length === 1 ? "lesson" : "lessons"} without one.</p>
          ) : (
            <ul className="divide-y rounded-lg border">{testParts.map((t) => row(t, `${base}/studio/scenarios/${t.id}`, `${base}/studio/scenarios/${t.id}/preview`))}</ul>
          )}
        </StepCard>

        <p className="text-sm text-muted-foreground">
          Need more control, like the order of lessons or what must be finished first?{" "}
          <Link href={`${base}/studio/modules/${topic.id}`} className="underline">
            Open it in the Studio
          </Link>
          .
        </p>
      </div>
    </>
  );
}
