import { Suspense } from "react";
import { NavLinks } from "@/components/shell/nav-links";
import { mayPublish } from "@/lib/learn/store";
import { requireBuilder } from "@/lib/tenant/guards";

export default function StudioLayout({ children, params }: LayoutProps<"/a/[agency]/studio">) {
  return (
    <div className="space-y-6">
      <Suspense fallback={<div className="h-8" />}>
        <StudioNav params={params} />
      </Suspense>
      <div>{children}</div>
    </div>
  );
}

async function StudioNav({ params }: { params: Promise<{ agency: string }> }) {
  const { agency: slug } = await params;
  const { agency, membership } = await requireBuilder(slug);
  const base = `/a/${slug}/studio`;
  return (
    <NavLinks
      label="Studio"
      className="flex-wrap"
      items={[
        { href: base, label: "Modules", exact: true, also: [`${base}/modules`, `${base}/lessons`] },
        // Courses go straight to trainees once assigned, so only people who may publish build them.
        ...(mayPublish(agency, membership.role) ? [{ href: `${base}/courses`, label: "Courses" }] : []),
        { href: `${base}/scenarios`, label: "Scenarios" },
        { href: `${base}/compliance`, label: "Compliance" },
      ]}
    />
  );
}
