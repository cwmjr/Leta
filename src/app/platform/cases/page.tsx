import type { Metadata } from "next";
import { NavLinks } from "@/components/shell/nav-links";
import { Suspense } from "react";
import { CasesView } from "@/components/law/library-views";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { requirePlatformAdmin } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Shared cases" };
export const maxDuration = 300;

export default function PlatformCasesPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  await requirePlatformAdmin();
  return (
    <>
      <NavLinks label="Shared law" className="mb-6 border-b pb-2" items={[{ href: "/platform/law", label: "Statutes and codes" }, { href: "/platform/cases", label: "Cases" }]} />
      <CasesView agency={null} slug={null} />
    </>
  );
}
