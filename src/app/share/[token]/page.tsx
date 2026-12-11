import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { RequestDemoPanel } from "@/components/share/request-demo";
import { getShared } from "@/lib/share/content";
import { trackShared } from "./actions";
import { SharedLessonList } from "./shared-lesson-list";
import { SharedLessonPage } from "./shared-lesson-page";

// Feedback on writing waits for an AI answer.
export const maxDuration = 120;

type Props = PageProps<"/share/[token]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const shared = await getShared((await params).token);
  return { title: shared?.module?.title ?? shared?.lesson?.title ?? "Training demo" };
}

export default function SharePage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { token } = await params;
  const shared = await getShared(token);
  if (!shared) notFound();
  if (!shared.module) return <SharedLessonPage token={token} />;
  return (
    <>
      <PageHeader title={shared.module.title} description={shared.module.description} />
      <SharedLessonList token={token} lessons={shared.lessons} track={trackShared.bind(null, token, null, "view")} />
      <RequestDemoPanel />
    </>
  );
}
