import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EyeIcon, PencilIcon, SendIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import type { EditorOptions } from "@/components/studio/editor-context";
import { getContentCheck } from "@/lib/compliance/store";
import { isAiConfigured } from "@/lib/ai/gateway";
import { listTrainingCases, listTrainingStatutes } from "@/lib/law/training";
import { caseCitation } from "@/lib/law/types";
import { citableSources } from "@/lib/learn/library";
import { lessonSources } from "@/lib/learn/sources";
import { listCategoryNames, mayPublish } from "@/lib/learn/store";
import type { ProcedureStep } from "@/lib/library/types";
import { requirementsFor } from "@/lib/policy/rules";
import { asBlocks, type Scenario } from "@/lib/scenarios/content";
import { getPlan, getScenario, getScenarioDraft, getScenarioKeys, listPolicyRules, listReportTypes, listScenarioSources, listVideos, peopleNames, scenarioEvents, scenarioObjectives } from "@/lib/scenarios/store";
import { POOL_LABELS, type ScenarioRow, type ScenarioVersion } from "@/lib/scenarios/types";
import { degreeNames, scenarioLibrary } from "@/lib/scenarios/workspace";
import { createClient } from "@/lib/supabase/server";
import { requireBuilder } from "@/lib/tenant/guards";
import { findSources, loadForm } from "../../actions";
import { checkContent, decideFinding } from "../../compliance/actions";
import { PublishedCheck } from "../../compliance/published";
import {
  acceptScenarioSources,
  clearScenarioNotes,
  deleteScenario,
  discardScenarioDraft,
  publishScenario,
  saveScenarioDetails,
  saveScenarioDraft,
  setScenarioArchived,
  startScenarioDraft,
  watchFootage,
  writeFormAnswersWithAi,
  writeScenarioWithAi,
} from "../actions";
import { ScenarioDetailsForm } from "./scenario-details";
import { ScenarioEditor } from "./scenario-editor";
import type { ScenarioOptions } from "./task-forms";

export const metadata: Metadata = { title: "Edit scenario" };
// Writing a whole scenario with AI takes a few minutes.
export const maxDuration = 300;

type Props = PageProps<"/a/[agency]/studio/scenarios/[scenarioId]">;

export default function StudioScenarioPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, scenarioId } = await params;
  const { agency, membership } = await requireBuilder(slug);
  const scenario = await getScenario(agency.id, scenarioId);
  const supabase = await createClient();
  const [plan, draft, eventIds, objectiveIds, categories, reportTypes, { data: events }, { data: objectives }] = await Promise.all([
    getPlan(agency.id, scenario.id),
    getScenarioDraft(agency.id, scenario.id),
    scenarioEvents(agency.id, scenario.id),
    scenarioObjectives(agency.id, scenario.id),
    listCategoryNames(agency.id),
    listReportTypes(agency.id),
    supabase.from("event_tags").select("id, label").eq("agency_id", agency.id).order("label").limit(500),
    supabase.from("objectives").select("id, code, title").eq("agency_id", agency.id).is("archived_at", null).order("code").order("title").limit(500),
  ]);
  const canPublish = mayPublish(agency, membership.role);
  const isLive = scenario.current_version_id !== null;
  const chosenEvents = eventIds.get(scenario.id) ?? [];
  const activeTypes = reportTypes.filter((t) => !t.archived_at || t.id === plan.report_type_id);

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/a/${slug}/studio/scenarios`} className="text-muted-foreground hover:underline">
          ← Scenarios
        </Link>
      </p>
      <PageHeader
        title={scenario.title}
        actions={
          isLive && !scenario.archived_at ? (
            <Link href={`/a/${slug}/test/assignments/new?scenario=${scenario.id}`} className={buttonVariants({ size: "sm" })}>
              <SendIcon aria-hidden />
              Assign
            </Link>
          ) : undefined
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{POOL_LABELS[scenario.pool]}</Badge>
            {isLive && <Badge>Published</Badge>}
            {draft && <Badge variant="secondary">{isLive ? "Unpublished changes" : "Draft"}</Badge>}
            {draft?.ai_generated && <Badge variant="outline">Written with AI</Badge>}
            {scenario.archived_at && <Badge variant="outline">Archived</Badge>}
          </span>
        }
      />
      <div className="space-y-8">
        <ScenarioDetailsForm
          initial={{
            title: scenario.title,
            categoryId: scenario.category_id,
            pool: scenario.pool,
            difficulty: scenario.difficulty,
            brief: plan.brief,
            tasks: plan.tasks,
            reportTypeId: plan.report_type_id,
            eventIds: chosenEvents,
            objectiveIds: objectiveIds.get(scenario.id) ?? [],
          }}
          categories={categories.map((c) => ({ id: c.id, label: c.name }))}
          events={(events ?? []).map((e) => ({ id: e.id, label: e.label }))}
          objectives={(objectives ?? []).map((o) => ({ id: o.id, label: o.code ? `${o.code} ${o.title}` : o.title }))}
          reportTypes={activeTypes.map((t) => ({ id: t.id, label: t.name }))}
          save={saveScenarioDetails.bind(null, slug, scenario.id)}
          startOpen={!draft?.content.tasks.length && !isLive}
        />
        <section aria-labelledby="content-title" className="space-y-4">
          <h2 id="content-title" className="text-lg font-semibold">
            Content
          </h2>
          {draft ? (
            <DraftEditor slug={slug} agencyId={agency.id} scenario={scenario} draft={draft} eventIds={chosenEvents} reportTypes={activeTypes} isLive={isLive} canPublish={canPublish} />
          ) : (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
              <p className="min-w-60 flex-1 text-sm">{isLive ? "Trainees get the published version. Start a draft to change it; attempts already under way finish on the version they started with." : "This scenario has no content yet."}</p>
              {isLive && (
                <Link href={`/a/${slug}/studio/scenarios/${scenario.id}/preview`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                  <EyeIcon aria-hidden />
                  Try it
                </Link>
              )}
              <ConfirmActionButton label={isLive ? "Edit as a new draft" : "Start the draft"} variant="default" action={startScenarioDraft.bind(null, slug, scenario.id)}>
                <PencilIcon aria-hidden />
                {isLive ? "Edit as a new draft" : "Start the draft"}
              </ConfirmActionButton>
            </div>
          )}
          {!draft && scenario.current_version_id && !scenario.archived_at && <PublishedCheck slug={slug} agencyId={agency.id} target={{ kind: "scenario", versionId: scenario.current_version_id }} canPublish={canPublish} />}
        </section>
        {(canPublish || !isLive) && (
          <section className="flex flex-wrap gap-2 border-t pt-6" aria-label="Archive or delete">
            {scenario.archived_at ? (
              <ConfirmActionButton label="Restore scenario" action={setScenarioArchived.bind(null, slug, scenario.id, false)}>
                Restore scenario
              </ConfirmActionButton>
            ) : (
              <ConfirmActionButton label="Archive scenario" action={setScenarioArchived.bind(null, slug, scenario.id, true)} confirm="Archive this scenario? Nobody can start it any more. Finished work is kept, and you can restore it later.">
                Archive scenario
              </ConfirmActionButton>
            )}
            <ConfirmActionButton label="Delete scenario" variant="ghost" action={deleteScenario.bind(null, slug, scenario.id)} confirm="Delete this scenario? This can't be undone.">
              Delete scenario
            </ConfirmActionButton>
          </section>
        )}
      </div>
    </>
  );
}

type DraftProps = {
  slug: string;
  agencyId: string;
  scenario: ScenarioRow;
  draft: ScenarioVersion;
  eventIds: string[];
  reportTypes: ScenarioOptions["reportTypes"];
  isLive: boolean;
  canPublish: boolean;
};

async function DraftEditor({ slug, agencyId, scenario: row, draft, eventIds, reportTypes, isLive, canPublish }: DraftProps) {
  const supabase = await createClient();
  const { keys, reviewNotes } = await getScenarioKeys(agencyId, draft.id);
  const scenario: Scenario = { content: draft.content, keys };
  const [recorded, library, statutes, cases, videos, rules, { data: procedures }, { data: forms }] = await Promise.all([
    listScenarioSources(agencyId, draft.id),
    scenarioLibrary(agencyId, scenario),
    listTrainingStatutes(agencyId),
    listTrainingCases(agencyId),
    listVideos(agencyId),
    listPolicyRules(agencyId),
    supabase.from("procedures").select("id, title, steps").eq("agency_id", agencyId).is("archived_at", null).order("title").limit(500),
    supabase.from("department_forms").select("id, name, current_version_id").eq("agency_id", agencyId).is("archived_at", null).not("current_version_id", "is", null).order("name").limit(500),
  ]);
  const { sources, missing } = await lessonSources(supabase, agencyId, asBlocks(scenario).blocks, recorded);

  // The answers may use something that has since left the training set or been archived. It can stay.
  const withUsed = (items: EditorOptions["statutes"], used: { id: string; label: string }[], note: string) => [...items, ...used.filter((u) => !items.some((i) => i.id === u.id)).map((u) => ({ id: u.id, label: `${u.label} (${note})` }))];
  const procedureRows = (procedures ?? []) as { id: string; title: string; steps: ProcedureStep[] }[];
  const editorLibrary: EditorOptions = {
    statutes: withUsed(statutes.filter((s) => !s.section.removed_at).map((s) => ({ id: s.law_section_id, label: `${s.section.citation} ${s.section.heading}`.trim() })), Object.values(library.laws).map((l) => ({ id: l.id, label: `${l.citation} ${l.heading}`.trim() })), "not in your training set"),
    cases: withUsed(cases.map((c) => ({ id: c.case_id, label: [c.caseLaw.name, caseCitation(c.caseLaw)].filter(Boolean).join(", ") + (c.caseLaw.treatment === "overruled" ? " (overruled)" : "") })), Object.values(library.cases).map((c) => ({ id: c.id, label: c.name })), "not in your training set"),
    procedures: withUsed(procedureRows.map((p) => ({ id: p.id, label: p.title })), Object.values(library.procedures).map((p) => ({ id: p.id, label: p.title })), "archived"),
    forms: (forms ?? []).map((f) => ({ id: f.id, label: f.name, versionId: f.current_version_id })),
  };
  const needs = requirementsFor(rules, { categoryId: row.category_id, eventTagIds: eventIds });
  const ruleNames = (ids: string[]) => ids.map((id) => rules.find((r) => r.id === id)?.name ?? "").filter(Boolean).join(", ");
  const options: ScenarioOptions = {
    reportTypes,
    degrees: Object.fromEntries(statutes.map((s) => [s.law_section_id, degreeNames(s.degrees)])),
    procedures: Object.fromEntries([...procedureRows, ...Object.values(library.procedures)].map((p) => [p.id, { title: p.title, steps: p.steps.map((s) => s.text) }])),
    videos: videos.map((v) => ({ id: v.id, title: v.title, aiAllowed: v.ai_processing_allowed })),
    required: {
      forms: [...needs.forms].flatMap(([id, by]) => {
        const form = editorLibrary.forms.find((f) => f.id === id);
        return form ? [{ id, name: form.label, rule: ruleNames(by) }] : [];
      }),
      procedures: [...needs.procedures].flatMap(([id, by]) => {
        const procedure = procedureRows.find((p) => p.id === id);
        return procedure ? [{ id, name: procedure.title, rule: ruleNames(by) }] : [];
      }),
    },
  };
  const aiReady = isAiConfigured();
  const target = { kind: "scenario" as const, versionId: draft.id };
  const check = await getContentCheck(agencyId, target);
  return (
    <ScenarioEditor
      key={draft.id}
      slug={slug}
      scenarioId={row.id}
      initial={scenario}
      updatedAt={draft.updated_at}
      sources={await citableSources(agencyId, sources)}
      missing={missing}
      reviewNotes={reviewNotes}
      library={editorLibrary}
      options={options}
      forms={library.forms}
      check={check}
      people={Object.fromEntries(await peopleNames((check.check?.findings ?? []).map((f) => f.resolved_by)))}
      isLive={isLive}
      canPublish={canPublish}
      actions={{
        save: saveScenarioDraft.bind(null, slug, draft.id),
        publish: publishScenario.bind(null, slug, draft.id),
        discard: discardScenarioDraft.bind(null, slug, draft.id),
        clearNotes: clearScenarioNotes.bind(null, slug, draft.id),
        acceptSources: acceptScenarioSources.bind(null, slug, draft.id),
        findSources: findSources.bind(null, slug),
        loadForm: loadForm.bind(null, slug),
        watch: watchFootage.bind(null, slug),
        decide: decideFinding.bind(null, slug),
        ...(aiReady && { check: checkContent.bind(null, slug, target), write: writeScenarioWithAi.bind(null, slug, row.id), draftAnswers: writeFormAnswersWithAi.bind(null, slug) }),
      }}
    />
  );
}
