import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronRightIcon, PlusIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { StepCard, StepPage } from "@/components/build/step-page";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { availableTasks } from "@/lib/build/store";
import { formatUsd } from "@/lib/ai/models";
import { CHECK_COST } from "@/lib/compliance/cost";
import { LESSON_COST, PLAN_COST } from "@/lib/learn/generate";
import { STARTER_MODULES } from "@/lib/learn/starter";
import { listLessons, listModules, mayPublish } from "@/lib/learn/store";
import { PLAN_SCENARIOS_COST, SCENARIO_COST } from "@/lib/scenarios/generate";
import { listReportTypes } from "@/lib/scenarios/store";
import { createClient } from "@/lib/supabase/server";
import { requireBuilder, type AgencyContext } from "@/lib/tenant/guards";
import { addStarterModule, planModuleWithAi, writeLessonWithAi } from "../../studio/actions";
import { checkLatest } from "../../studio/compliance/actions";
import { planScenariosWithAi, writeScenarioWithAi } from "../../studio/scenarios/actions";
import { topicParts } from "../actions";
import { CreateTopic } from "./create-topic";

export const metadata: Metadata = { title: "Lessons and Tests" };
// Each lesson and the test is written in a request of its own; planning can take a couple of minutes.
export const maxDuration = 300;

export default function TrainingStepPage({ params }: PageProps<"/a/[agency]/build/training">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

/** About what AI spends on a topic of four lessons and a test, each checked. */
const TOPIC_COST = PLAN_COST + PLAN_SCENARIOS_COST + 4 * (LESSON_COST + CHECK_COST) + SCENARIO_COST + CHECK_COST;

async function Content({ params }: Pick<PageProps<"/a/[agency]/build/training">, "params">) {
  const { agency: slug } = await params;
  const ctx = await requireBuilder(slug);
  const description = "Say what to teach. AI writes a topic's lessons and a test to match, from your policy, law and report standards. You check them, publish, and assign.";
  const body = <Body ctx={ctx} />;
  // FTOs who build training make topics; the steps before this one are an admin's.
  return ctx.membership.role === "admin" ? (
    <StepPage agencyId={ctx.agency.id} slug={slug} current="training" description={description}>
      {body}
    </StepPage>
  ) : (
    <>
      <PageHeader title="Lessons and Tests" description={description} />
      <div className="space-y-6">{body}</div>
    </>
  );
}

async function Body({ ctx: { agency, membership } }: { ctx: AgencyContext }) {
  const slug = agency.slug;
  const supabase = await createClient();
  const [modules, lessons, reportTypes, { data: tests }, { data: videos }, tasks] = await Promise.all([
    listModules(agency.id),
    listLessons(agency.id),
    listReportTypes(agency.id),
    supabase.from("scenarios").select("id, title, module_id, current_version_id").eq("agency_id", agency.id).is("archived_at", null).not("module_id", "is", null),
    supabase.from("video_assets").select("id, title, description").eq("agency_id", agency.id).eq("ai_processing_allowed", true).order("created_at", { ascending: false }).limit(5),
    availableTasks(agency.id),
  ]);
  const topics = modules
    .filter((m) => m.status !== "archived")
    .map((m) => {
      const own = lessons.filter((l) => l.module_id === m.id && !l.archived_at);
      const test = (tests ?? []).filter((t) => t.module_id === m.id);
      return { module: m, lessons: own.length, live: own.filter((l) => l.current_version_id).length, tests: test.length, liveTests: test.filter((t) => t.current_version_id).length };
    });
  const starters = STARTER_MODULES.filter((s) => !modules.some((m) => m.title === s.title));

  return (
    <>
      <StepCard id="create-title" title="Make a Topic">
        {isAiConfigured() ? (
          <CreateTopic
            slug={slug}
            videos={(videos ?? []).map((v) => ({ id: v.id as string, title: v.title as string, notes: (v.description as string) ?? "" }))}
            reportTypes={reportTypes.filter((t) => !t.archived_at).map((t) => ({ id: t.id, name: t.name }))}
            tasks={tasks}
            cost={`About ${formatUsd(TOPIC_COST)} of AI for four lessons and a test.`}
            plan={planModuleWithAi.bind(null, slug)}
            planTest={planScenariosWithAi.bind(null, slug)}
            parts={topicParts.bind(null, slug)}
            writeLesson={writeLessonWithAi.bind(null, slug)}
            writeTest={writeScenarioWithAi.bind(null, slug)}
            check={async (kind: "lesson" | "scenario", id: string) => {
              "use server";
              return checkLatest(slug, kind, id, "written");
            }}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            AI isn&apos;t connected yet. You can write lessons and tests yourself in the{" "}
            <Link href={`/a/${slug}/studio`} className="underline">
              Studio
            </Link>
            .
          </p>
        )}
        {starters.map((s) => (
          <div key={s.key} className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/50 p-3 text-sm">
            <p className="min-w-60 flex-1">
              <span className="font-medium">Or start with {s.title}:</span> {s.lessons.length} ready-made lessons on report writing that work in any state. No AI needed.
            </p>
            <ConfirmActionButton label={`Add ${s.title}`} action={addStarterModule.bind(null, slug, s.key)}>
              <PlusIcon aria-hidden />
              Add it
            </ConfirmActionButton>
          </div>
        ))}
      </StepCard>

      <StepCard id="topics-title" title="Your Topics" note={mayPublish(agency, membership.role) ? "Open one to read its lessons and test, publish them, and assign them." : "Open one to read its lessons and test. An agency admin publishes them."}>
        {topics.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-5 text-sm text-muted-foreground">None yet.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {topics.map((t) => (
              <li key={t.module.id}>
                <Link href={`/a/${slug}/build/training/${t.module.id}`} className="flex flex-wrap items-center gap-3 px-3 py-3 hover:bg-accent/40">
                  <span className="min-w-56 flex-1">
                    <span className="block font-medium">{t.module.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {t.lessons} {t.lessons === 1 ? "lesson" : "lessons"} · {t.tests ? `${t.tests} ${t.tests === 1 ? "test" : "tests"}` : "no test yet"}
                    </span>
                  </span>
                  {t.module.status === "published" && t.liveTests === t.tests && t.tests > 0 ? (
                    <Badge className="bg-done text-white">Published</Badge>
                  ) : t.module.status === "published" ? (
                    <Badge variant="secondary">Partly published</Badge>
                  ) : (
                    <Badge variant="outline">To review</Badge>
                  )}
                  <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </StepCard>
    </>
  );
}
