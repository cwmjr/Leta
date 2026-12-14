import type { Metadata } from "next";
import { Suspense } from "react";
import { PlusIcon } from "lucide-react";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { StepPage } from "@/components/build/step-page";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { STARTER_MODULES } from "@/lib/learn/starter";
import { listModules } from "@/lib/learn/store";
import { requireBuilder } from "@/lib/tenant/guards";
import { addStarterModule } from "../../studio/actions";
import { MakeLesson } from "../make-lesson";
import { TopicList } from "../topic-list";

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

async function Content({ params }: Pick<PageProps<"/a/[agency]/build/training">, "params">) {
  const { agency: slug } = await params;
  const ctx = await requireBuilder(slug);
  const modules = await listModules(ctx.agency.id);
  const starters = STARTER_MODULES.filter((s) => !modules.some((m) => m.title === s.title));
  const description = "Say what to teach and tick what goes in. AI writes it from your library; you read it, publish it and assign it.";
  const body = (
    <>
      <MakeLesson ctx={ctx} />
      <TopicList ctx={ctx} />
      {starters.map((s) => (
        <div key={s.key} className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm">
          <p className="min-w-60 flex-1">
            <span className="font-medium">Ready-made: {s.title}.</span> {s.lessons.length} lessons on report writing that work in any state. No AI needed.
          </p>
          <ConfirmActionButton label={`Add ${s.title}`} action={addStarterModule.bind(null, slug, s.key)}>
            <PlusIcon aria-hidden />
            Add it
          </ConfirmActionButton>
        </div>
      ))}
    </>
  );
  // FTOs who build training make lessons; the steps before this one are an admin's.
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
