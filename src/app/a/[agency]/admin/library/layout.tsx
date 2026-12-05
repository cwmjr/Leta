import { Suspense } from "react";
import { NavLinks } from "@/components/shell/nav-links";

export default function LibraryLayout({ children, params }: LayoutProps<"/a/[agency]/admin/library">) {
  return (
    <div className="space-y-6">
      <Suspense fallback={<div className="h-8" />}>
        <LibraryNav params={params} />
      </Suspense>
      {children}
    </div>
  );
}

async function LibraryNav({ params }: { params: Promise<{ agency: string }> }) {
  const { agency } = await params;
  const base = `/a/${agency}/admin/library`;
  return (
    <NavLinks
      label="Library"
      className="flex-wrap"
      items={[
        { href: base, label: "Overview", exact: true },
        { href: `${base}/forms`, label: "Forms" },
        { href: `${base}/documents`, label: "Documents" },
        { href: `${base}/procedures`, label: "Procedures" },
        { href: `${base}/report-types`, label: "Report types" },
        { href: `${base}/footage`, label: "Footage" },
        { href: `${base}/policy-rules`, label: "Policy rules" },
        { href: `${base}/categories`, label: "Categories & events" },
        { href: `${base}/objectives`, label: "Objectives" },
        { href: `${base}/law`, label: "Law" },
        { href: `${base}/cases`, label: "Cases" },
        { href: `${base}/training-set`, label: "Training set" },
        { href: `${base}/ai-setup`, label: "AI setup" },
      ]}
    />
  );
}
