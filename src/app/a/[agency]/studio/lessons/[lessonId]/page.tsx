import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EyeIcon, PencilIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { SharePanel } from "@/components/share/share-panel";
import { isAiConfigured } from "@/lib/ai/gateway";
import { listTrainingCases, listTrainingStatutes } from "@/lib/law/training";
import { caseCitation } from "@/lib/law/types";
import { citableSources, loadLessonLibrary } from "@/lib/learn/library";
import { lessonSources } from "@/lib/learn/sources";
import { getDraft, getLesson, getModule, getStaffKeys, lessonObjectives, listSources, mayPublish } from "@/lib/learn/store";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import {
  acceptCurrentSources,
  clearReviewNotes,
  deleteLesson,
  discardDraft,
  findSources,
  loadForm,
  publishLesson,
  rewriteBlockWithAi,
  saveDraft,
  saveLessonDetails,
  setLessonArchived,
  startDraft,
  writeLessonWithAi,
} from "../../actions";
import type { EditorOptions } from "@/components/studio/editor-context";
import { getContentCheck } from "@/lib/compliance/store";
import { peopleNames } from "@/lib/scenarios/store";
import { checkContent, decideFinding } from "../../compliance/actions";
import { PublishedCheck } from "../../compliance/published";
import { LessonDetailsForm } from "./lesson-details";
import { LessonEditor } from "./lesson-editor";

export const metadata: Metadata = { title: "Edit lesson" };
// Writing a whole lesson with AI takes a few minutes.
export const maxDuration = 300;

type Props = PageProps<"/a/[agency]/studio/lessons/[lessonId]">;

export default function StudioLessonPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

/** What the agency has for the editor's pickers. */
async function editorOptions(agencyId: string): Promise<EditorOptions> {
  const supabase = await createClient();
  const [statutes, cases, procedures, forms] = await Promise.all([
    listTrainingStatutes(agencyId),
    listTrainingCases(agencyId),
    supabase.from("procedures").select("id, title").eq("agency_id", agencyId).is("archived_at", null).order("title").limit(500),
    supabase.from("department_forms").select("id, name, current_version_id").eq("agency_id", agencyId).is("archived_at", null).not("current_version_id", "is", null).order("name").limit(500),
  ]);
  return {
    statutes: statutes.filter((s) => !s.section.removed_at).map((s) => ({ id: s.law_section_id, label: `${s.section.citation} ${s.section.heading}`.trim() })),
    cases: cases.map((c) => ({ id: c.case_id, label: [c.caseLaw.name, caseCitation(c.caseLaw)].filter(Boolean).join(", ") + (c.caseLaw.treatment === "overruled" ? " (overruled)" : "") })),
    procedures: (procedures.data ?? []).map((p) => ({ id: p.id, label: p.title })),
    forms: (forms.data ?? []).map((f) => ({ id: f.id, label: f.name, versionId: f.current_version_id })),
  };
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, lessonId } = await params;
  const { agency, membership } = await requireMembership(slug, ["admin", "fto"]);
  const lesson = await getLesson(agency.id, lessonId);
  const supabase = await createClient();
  const [learnModule, draft, chosen, { data: objectives }] = await Promise.all([
    getModule(agency.id, lesson.module_id),
    getDraft(agency.id, lesson.id),
    lessonObjectives(agency.id, [lesson.id]),
    supabase.from("objectives").select("id, code, title").eq("agency_id", agency.id).is("archived_at", null).order("code").order("title").limit(500),
  ]);
  const canPublish = mayPublish(agency, membership.role);
  const isLive = lesson.current_version_id !== null;
  const aiReady = isAiConfigured();

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/a/${slug}/studio/modules/${learnModule.id}`} className="text-muted-foreground hover:underline">
          ← {learnModule.title}
        </Link>
      </p>
      <PageHeader
        title={lesson.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {isLive && <Badge>Published</Badge>}
            {draft && <Badge variant="secondary">{isLive ? "Unpublished changes" : "Draft"}</Badge>}
            {draft?.ai_generated && <Badge variant="outline">Written with AI</Badge>}
            {lesson.archived_at && <Badge variant="outline">Archived</Badge>}
          </span>
        }
        actions={
          isLive &&
          learnModule.status === "published" &&
          !lesson.archived_at && (
            <Link href={`/a/${slug}/learn/lessons/${lesson.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              View in Learn
            </Link>
          )
        }
      />
      <div className="space-y-8">
        <LessonDetailsForm
          initial={{ title: lesson.title, summary: lesson.summary, brief: lesson.brief, objectiveIds: (chosen.get(lesson.id) ?? []).map((o) => o.id) }}
          objectives={(objectives ?? []).map((o) => ({ id: o.id, label: o.code ? `${o.code} ${o.title}` : o.title }))}
          save={saveLessonDetails.bind(null, slug, lesson.id)}
          startOpen={!draft?.blocks.length && !isLive}
        />
        <section aria-labelledby="content-title" className="space-y-4">
          <h2 id="content-title" className="text-lg font-semibold">
            Content
          </h2>
          {draft ? (
            <DraftEditor slug={slug} agencyId={agency.id} lessonId={lesson.id} draft={draft} isLive={isLive} canPublish={canPublish} aiReady={aiReady} />
          ) : (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
              <p className="min-w-60 flex-1 text-sm">{isLive ? "Trainees see the published version. Start a draft to change it; they keep the current one until you publish the new one." : "This lesson has no content yet."}</p>
              {isLive && (
                <Link href={`/a/${slug}/studio/lessons/${lesson.id}/preview`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                  <EyeIcon aria-hidden />
                  Try it
                </Link>
              )}
              <ConfirmActionButton label={isLive ? "Edit as a new draft" : "Start the draft"} variant="default" action={startDraft.bind(null, slug, lesson.id)}>
                <PencilIcon aria-hidden />
                {isLive ? "Edit as a new draft" : "Start the draft"}
              </ConfirmActionButton>
            </div>
          )}
          {!draft && lesson.current_version_id && !lesson.archived_at && <PublishedCheck slug={slug} agencyId={agency.id} target={{ kind: "lesson", versionId: lesson.current_version_id }} canPublish={canPublish} />}
        </section>
        <SharePanel agency={agency} target="lesson" targetId={lesson.id} published={isLive && !lesson.archived_at && learnModule.status === "published"} />
        {(canPublish || !isLive) && (
          <section className="flex flex-wrap gap-2 border-t pt-6" aria-label="Archive or delete">
            {lesson.archived_at ? (
              <ConfirmActionButton label="Restore lesson" action={setLessonArchived.bind(null, slug, lesson.id, false)}>
                Restore lesson
              </ConfirmActionButton>
            ) : (
              <ConfirmActionButton label="Archive lesson" action={setLessonArchived.bind(null, slug, lesson.id, true)} confirm="Archive this lesson? Trainees won't see it, and it no longer counts toward finishing the module. You can restore it later.">
                Archive lesson
              </ConfirmActionButton>
            )}
            <ConfirmActionButton label="Delete lesson" variant="ghost" action={deleteLesson.bind(null, slug, lesson.id)} confirm="Delete this lesson? This can't be undone.">
              Delete lesson
            </ConfirmActionButton>
          </section>
        )}
      </div>
    </>
  );
}

type DraftProps = { slug: string; agencyId: string; lessonId: string; draft: NonNullable<Awaited<ReturnType<typeof getDraft>>>; isLive: boolean; canPublish: boolean; aiReady: boolean };

async function DraftEditor({ slug, agencyId, lessonId, draft, isLive, canPublish, aiReady }: DraftProps) {
  const supabase = await createClient();
  const target = { kind: "lesson" as const, versionId: draft.id };
  const [{ keys, reviewNotes }, recorded, options, library, check] = await Promise.all([getStaffKeys(agencyId, draft.id), listSources(agencyId, draft.id), editorOptions(agencyId), loadLessonLibrary(agencyId, draft.blocks), getContentCheck(agencyId, target)]);
  const { sources, missing } = await lessonSources(supabase, agencyId, draft.blocks, recorded);
  // The lesson may already use something that has left the training set or been archived. It can stay.
  const withUsed = (items: EditorOptions["statutes"], used: { id: string; label: string }[], note: string) => [
    ...items,
    ...used.filter((u) => !items.some((i) => i.id === u.id)).map((u) => ({ id: u.id, label: `${u.label} (${note})` })),
  ];
  const allOptions: EditorOptions = {
    ...options,
    statutes: withUsed(options.statutes, Object.values(library.laws).map((l) => ({ id: l.id, label: `${l.citation} ${l.heading}`.trim() })), "not in your training set"),
    cases: withUsed(options.cases, Object.values(library.cases).map((c) => ({ id: c.id, label: c.name })), "not in your training set"),
    procedures: withUsed(options.procedures, Object.values(library.procedures).map((p) => ({ id: p.id, label: p.title })), "archived"),
  };
  return (
    <LessonEditor
      key={draft.id}
      slug={slug}
      lessonId={lessonId}
      initial={{ blocks: draft.blocks, keys }}
      updatedAt={draft.updated_at}
      sources={await citableSources(agencyId, sources)}
      missing={missing}
      reviewNotes={reviewNotes}
      options={allOptions}
      forms={library.forms}
      check={check}
      people={Object.fromEntries(await peopleNames((check.check?.findings ?? []).map((f) => f.resolved_by)))}
      isLive={isLive}
      canPublish={canPublish}
      actions={{
        save: saveDraft.bind(null, slug, draft.id),
        publish: publishLesson.bind(null, slug, draft.id),
        discard: discardDraft.bind(null, slug, draft.id),
        clearNotes: clearReviewNotes.bind(null, slug, draft.id),
        acceptSources: acceptCurrentSources.bind(null, slug, draft.id),
        findSources: findSources.bind(null, slug),
        loadForm: loadForm.bind(null, slug),
        decide: decideFinding.bind(null, slug),
        ...(aiReady && { check: checkContent.bind(null, slug, target), write: writeLessonWithAi.bind(null, slug, lessonId), rewriteBlock: rewriteBlockWithAi.bind(null, slug, lessonId) }),
      }}
    />
  );
}
