import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { SharePanel } from "@/components/share/share-panel";
import { isAiConfigured } from "@/lib/ai/gateway";
import { listCheckOverview } from "@/lib/compliance/store";
import { getModule, listCategoryNames, listDrafts, listLessons, listModules, listPrerequisites, mayPublish } from "@/lib/learn/store";
import { MODULE_STATUS_LABELS } from "@/lib/learn/types";
import { requireBuilder } from "@/lib/tenant/guards";
import { createLesson, deleteModule, reorderLessons, saveModule, setModuleStatus, writeLessonWithAi } from "../../actions";
import { checkLatest } from "../../compliance/actions";
import { AddLessonForm, LessonList } from "./lesson-list";
import { ModuleDetails } from "./module-details";

export const metadata: Metadata = { title: "Module" };
// AI writes one lesson per request.
export const maxDuration = 300;

type Props = PageProps<"/a/[agency]/studio/modules/[moduleId]">;

export default function StudioModulePage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, moduleId } = await params;
  const { agency, membership } = await requireBuilder(slug);
  const learnModule = await getModule(agency.id, moduleId);
  const [lessons, modules, prerequisites, categories, checks] = await Promise.all([
    listLessons(agency.id, learnModule.id),
    listModules(agency.id),
    listPrerequisites(agency.id),
    listCategoryNames(agency.id),
    listCheckOverview(agency.id),
  ]);
  const drafts = await listDrafts(agency.id, lessons.map((l) => l.id));
  const canPublish = mayPublish(agency, membership.role);
  const published = learnModule.status === "published";
  const anyLive = lessons.some((l) => l.current_version_id && !l.archived_at);
  const status = setModuleStatus.bind(null, slug, learnModule.id);

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/a/${slug}/studio`} className="text-muted-foreground hover:underline">
          ← Studio
        </Link>
      </p>
      <PageHeader
        title={learnModule.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant={published ? "default" : "secondary"}>{MODULE_STATUS_LABELS[learnModule.status]}</Badge>
            {published ? "Trainees can see its published lessons." : "Trainees can't see this module."}
          </span>
        }
        actions={
          <>
            {published && anyLive && (
              <Link href={`/a/${slug}/learn/modules/${learnModule.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                View in Learn
              </Link>
            )}
            {published && anyLive && (
              <Link href={`/a/${slug}/test/assignments/new?module=${learnModule.id}`} className={buttonVariants({ size: "sm" })}>
                Assign
              </Link>
            )}
            {canPublish && published && (
              <ConfirmActionButton label="Unpublish" action={status.bind(null, "draft")} confirm="Unpublish this module? Trainees won't see it until it's published again. Their progress is kept.">
                Unpublish
              </ConfirmActionButton>
            )}
            {canPublish && !published && (
              <ConfirmActionButton label="Publish module" variant="default" disabled={!anyLive} title={anyLive ? undefined : "Publish at least one lesson first"} action={status.bind(null, "published")}>
                Publish module
              </ConfirmActionButton>
            )}
          </>
        }
      />
      <div className="space-y-8">
        {!canPublish && <p className="rounded-lg bg-muted px-4 py-3 text-sm">You can write and edit drafts here. An agency admin reviews and publishes them.</p>}
        <section className="space-y-3" aria-labelledby="lessons-title">
          <h2 id="lessons-title" className="text-lg font-semibold">
            Lessons
          </h2>
          <LessonList
            slug={slug}
            lessons={lessons.map((l) => ({
              id: l.id,
              title: l.title,
              summary: l.summary,
              brief: l.brief,
              live: l.current_version_id !== null,
              archived: l.archived_at !== null,
              draftBlocks: drafts.get(l.id)?.blocks.length ?? null,
              checks: checks.filter((c) => c.content_id === l.id),
            }))}
            reorder={reorderLessons.bind(null, slug)}
            write={isAiConfigured() ? writeLessonWithAi.bind(null, slug) : undefined}
            check={async (lessonId) => {
              "use server";
              return checkLatest(slug, "lesson", lessonId, "written");
            }}
          />
          <AddLessonForm create={createLesson.bind(null, slug, learnModule.id)} />
        </section>
        <section className="space-y-3" aria-labelledby="details-title">
          <h2 id="details-title" className="text-lg font-semibold">
            Details
          </h2>
          <ModuleDetails
            initial={{ title: learnModule.title, description: learnModule.description, categoryId: learnModule.category_id, requires: prerequisites.get(learnModule.id) ?? [] }}
            categories={categories}
            others={modules.filter((m) => m.id !== learnModule.id && m.status !== "archived").map((m) => ({ id: m.id, label: m.title }))}
            save={saveModule.bind(null, slug, learnModule.id)}
          />
        </section>
        <SharePanel agency={agency} target="module" targetId={learnModule.id} published={published && anyLive} />
        {(canPublish || !published) && (
          <section className="flex flex-wrap gap-2 border-t pt-6" aria-label="Archive or delete">
            {learnModule.status === "archived" ? (
              <ConfirmActionButton label="Restore as a draft" action={status.bind(null, "draft")}>
                Restore as a draft
              </ConfirmActionButton>
            ) : (
              <ConfirmActionButton label="Archive module" action={status.bind(null, "archived")} confirm="Archive this module? Trainees won't see it. You can restore it later.">
                Archive module
              </ConfirmActionButton>
            )}
            <ConfirmActionButton label="Delete module" variant="ghost" action={deleteModule.bind(null, slug, learnModule.id)} confirm="Delete this module and all its lessons? This can't be undone.">
              Delete module
            </ConfirmActionButton>
          </section>
        )}
      </div>
    </>
  );
}
