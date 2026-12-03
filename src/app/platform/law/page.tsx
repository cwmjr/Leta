import type { Metadata } from "next";
import { Suspense } from "react";
import { LawSourcesView } from "@/components/law/library-views";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { requirePlatformAdmin } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Shared law" };

// Reading a long code can take a minute or two; this also applies to the page's Server Actions.
export const maxDuration = 300;

export default function PlatformLawPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  await requirePlatformAdmin();
  return <LawSourcesView agency={null} slug={null} />;
}
