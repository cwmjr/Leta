import { Suspense } from "react";
import { SectionNav } from "@/components/shell/section-nav";

export default function LibraryLayout({ children, params }: LayoutProps<"/a/[agency]/admin/library">) {
  return (
    <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
      <aside className="lg:sticky lg:top-20 lg:self-start">
        <Suspense fallback={<div className="h-9" />}>
          <LibraryNav params={params} />
        </Suspense>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

async function LibraryNav({ params }: { params: Promise<{ agency: string }> }) {
  const { agency } = await params;
  const base = `/a/${agency}/admin/library`;
  return (
    <SectionNav
      label="Library"
      groups={[
        { items: [{ href: base, label: "Overview", exact: true, also: [`${base}/ai-setup`] }] },
        {
          title: "Policy and forms",
          items: [
            { href: `${base}/documents`, label: "Documents" },
            { href: `${base}/forms`, label: "Forms" },
            { href: `${base}/procedures`, label: "Procedures" },
            { href: `${base}/report-types`, label: "Report types" },
            { href: `${base}/footage`, label: "Footage" },
          ],
        },
        { title: "Law", items: [{ href: `${base}/training-set`, label: "Statutes and cases", also: [`${base}/law`, `${base}/cases`] }] },
        {
          title: "How training is organized",
          items: [
            { href: `${base}/categories`, label: "Categories and events" },
            { href: `${base}/objectives`, label: "Objectives" },
            { href: `${base}/policy-rules`, label: "Policy rules" },
          ],
        },
      ]}
    />
  );
}
