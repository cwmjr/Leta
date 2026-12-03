import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { TutorPage } from "../tutor-page";

export const metadata: Metadata = { title: "Tutor" };

type Props = PageProps<"/a/[agency]/tutor/[threadId]">;

export default function ConversationPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency, threadId } = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(threadId)) notFound();
  return <TutorPage slug={agency} threadId={threadId} />;
}
