import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { TutorPage } from "./tutor-page";

export const metadata: Metadata = { title: "Tutor" };

type Props = PageProps<"/a/[agency]/tutor">;

export default function NewConversationPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency } = await params;
  return <TutorPage slug={agency} />;
}
