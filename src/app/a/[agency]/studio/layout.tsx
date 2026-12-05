import { Suspense } from "react";
import { NavLinks } from "@/components/shell/nav-links";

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
  const { agency } = await params;
  const base = `/a/${agency}/studio`;
  return (
    <NavLinks
      label="Studio"
      className="flex-wrap"
      items={[
        { href: base, label: "Lessons", exact: true, also: [`${base}/modules`, `${base}/lessons`] },
        { href: `${base}/scenarios`, label: "Scenarios" },
        { href: `${base}/compliance`, label: "Compliance" },
      ]}
    />
  );
}
