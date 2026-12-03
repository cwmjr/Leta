import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { LawText } from "@/components/law/law-text";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { lawPaths } from "@/lib/law/paths";
import { getSection } from "@/lib/law/queries";

export const metadata: Metadata = { title: "Section" };

type Props = PageProps<"/platform/law/[sourceId]/sections/[sectionId]">;

export default function PlatformSectionPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  await requirePlatformAdmin();
  const { sectionId } = await params;
  const section = await getSection(sectionId);
  if (section.agency_id !== null) notFound();
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={lawPaths(null).source(section.source.id)} className="text-muted-foreground hover:underline">
          ← {section.source.title}
        </Link>
      </p>
      <PageHeader title={`${section.citation}${section.heading ? ` ${section.heading}` : ""}`} description={section.path.join(" › ")} />
      {section.removed_at && (
        <p className="mb-4">
          <Badge variant="destructive">No longer in the latest version of the code</Badge>
        </p>
      )}
      <LawText body={section.body} className="max-w-3xl" />
    </>
  );
}
