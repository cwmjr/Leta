import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { TutorPage } from "./tutor-page";

export const metadata: Metadata = { title: "Tutor" };

type Props = PageProps<"/a/[agency]/tutor">;

export default function NewConversationPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ agency }, { q }] = await Promise.all([params, searchParams]);
  return <TutorPage slug={agency} question={typeof q === "string" ? q.slice(0, 2000) : undefined} />;
}
