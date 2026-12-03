import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { getShared } from "@/lib/share/content";
import { SharedLessonPage } from "../shared-lesson-page";

export const maxDuration = 120;

type Props = PageProps<"/share/[token]/[lessonId]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token, lessonId } = await params;
  return { title: (await getShared(token, lessonId))?.lesson?.title ?? "Training demo" };
}

export default function ShareLessonPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { token, lessonId } = await params;
  return <SharedLessonPage token={token} lessonId={lessonId} />;
}
