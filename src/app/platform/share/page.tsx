import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Share2Icon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { ShareLinkList } from "@/components/share/share-links";
import { getMyMemberships, requirePlatformAdmin } from "@/lib/auth/dal";
import { siteUrl } from "@/lib/env";
import { listShareLinks } from "@/lib/share/links";
import { createClient } from "@/lib/supabase/server";
import { revokeShareLink } from "./actions";

export const metadata: Metadata = { title: "Public Links" };

export default function ShareLinksPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  await requirePlatformAdmin();
  const supabase = await createClient();
  const [links, memberships, { data: demo }] = await Promise.all([listShareLinks(), getMyMemberships(), supabase.from("agencies").select("id, name, slug").eq("is_demo", true).maybeSingle()]);
  const belongs = memberships.some((m) => m.agency.id === demo?.id);
  return (
    <>
      <PageHeader title="Public Links" description="Demo lessons anyone can open without signing in. Only the demo agency's content can be shared, and only by platform admins." />
      {links.length > 0 ? (
        <ShareLinkList links={links} siteUrl={siteUrl()} revoke={revokeShareLink} demoSlug={demo?.slug} />
      ) : (
        <EmptyState icon={Share2Icon} title="No Public Links Yet">
          {!demo ? (
            <>
              Create the demo agency on the{" "}
              <Link href="/platform" className="underline">
                Agencies
              </Link>{" "}
              page first.
            </>
          ) : belongs ? (
            <>
              Open a published module or lesson in{" "}
              <Link href={`/a/${demo.slug}/studio`} className="underline">
                {demo.name}&apos;s studio
              </Link>{" "}
              and choose Share publicly.
            </>
          ) : (
            <>
              Add yourself to{" "}
              <Link href={`/platform/agencies/${demo.id}`} className="underline">
                {demo.name}
              </Link>{" "}
              as an admin, then share a published module from its studio.
            </>
          )}
        </EmptyState>
      )}
    </>
  );
}
