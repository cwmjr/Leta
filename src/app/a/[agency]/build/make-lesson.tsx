import Link from "next/link";
import type { CheckTile } from "@/components/forms/check-tiles";
import { StepCard } from "@/components/build/step-page";
import { isAiConfigured } from "@/lib/ai/gateway";
import { availableTasks } from "@/lib/build/store";
import { PART_LABELS, type Part } from "@/lib/learn/recipe";
import { listReportTypes } from "@/lib/scenarios/store";
import { createClient } from "@/lib/supabase/server";
import type { AgencyContext } from "@/lib/tenant/guards";
import { findLessonParts, planModuleWithAi, writeLessonWithAi } from "../studio/actions";
import { checkLatest } from "../studio/compliance/actions";
import { planScenariosWithAi, writeScenarioWithAi } from "../studio/scenarios/actions";
import { topicParts } from "./actions";
import { LessonBuilder } from "./lesson-builder";

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** How much of each part the library has, for the tiles: what's there, or what to add first. */
async function partTiles({ agency, membership }: AgencyContext): Promise<CheckTile<Part>[]> {
  const supabase = await createClient();
  const head = { count: "exact", head: true } as const;
  const counted = async (query: PromiseLike<{ count: number | null }>) => (await query).count ?? 0;
  const of = (table: string) => supabase.from(table).select("id", head).eq("agency_id", agency.id);
  const [statutes, cases, documents, procedures, forms] = await Promise.all([
    counted(of("agency_training_statutes")),
    counted(of("agency_training_cases")),
    counted(of("standards_documents").eq("ingest_status", "ready")),
    counted(of("procedures").is("archived_at", null)),
    counted(of("department_forms").is("archived_at", null).not("current_version_id", "is", null)),
  ]);
  // Only an admin can add to the library.
  const add = (path: string, action: string) => (membership.role === "admin" ? { href: `/a/${agency.slug}/build/${path}`, action } : {});
  const tile = (value: Part, hint: string, missing?: CheckTile["missing"]): CheckTile<Part> => ({ value, label: PART_LABELS[value], hint, missing });
  return [
    tile("law", n(statutes, "statute"), statutes ? undefined : { text: "None yet.", ...add("laws", "Choose statutes") }),
    tile("cases", n(cases, "case"), cases ? undefined : { text: "None yet.", ...add("laws", "Add cases") }),
    tile("policy", [documents && n(documents, "document"), procedures && n(procedures, "procedure")].filter(Boolean).join(", "), documents + procedures ? undefined : { text: "None yet.", ...add("policy", "Upload your policy") }),
    tile("scenario", "One call, start to finish"),
    tile("report", "Trainees write it up"),
    tile("forms", `${n(forms, "form")} to fill in`, forms ? undefined : { text: "None yet.", ...add("materials", "Add a form") }),
  ];
}

/** The one place training is made: what to teach, what goes in it, and AI writes it. */
export async function MakeLesson({ ctx }: { ctx: AgencyContext }) {
  const { agency } = ctx;
  const slug = agency.slug;
  const supabase = await createClient();
  const [tiles, reportTypes, { data: videos }, tasks] = await Promise.all([
    partTiles(ctx),
    listReportTypes(agency.id),
    supabase.from("video_assets").select("id, title, description").eq("agency_id", agency.id).eq("ai_processing_allowed", true).order("created_at", { ascending: false }).limit(5),
    availableTasks(agency.id),
  ]);
  return (
    <StepCard id="make-title" title="Make a Lesson">
      {isAiConfigured() ? (
        <LessonBuilder
          slug={slug}
          tiles={tiles}
          reportTypes={reportTypes.filter((t) => !t.archived_at).map((t) => ({ id: t.id, name: t.name }))}
          videos={(videos ?? []).map((v) => ({ id: v.id as string, title: v.title as string, notes: (v.description as string) ?? "" }))}
          tasks={tasks}
          find={findLessonParts.bind(null, slug)}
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
          Automatic writing isn&apos;t available yet. You can write lessons and tests yourself in the{" "}
          <Link href={`/a/${slug}/studio`} className="underline">
            Studio
          </Link>
          .
        </p>
      )}
    </StepCard>
  );
}
