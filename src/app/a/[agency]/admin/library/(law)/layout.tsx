import { Suspense } from "react";
import { NavLinks } from "@/components/shell/nav-links";

/** The law an agency trains on, the codes it can choose from, and the cases: one place with three views. */
export default function LawLayout({ children, params }: LayoutProps<"/a/[agency]/admin/library">) {
  return (
    <div className="space-y-6">
      <Suspense fallback={<div className="h-9" />}>
        <Tabs params={params} />
      </Suspense>
      {children}
    </div>
  );
}

async function Tabs({ params }: { params: Promise<{ agency: string }> }) {
  const { agency } = await params;
  const base = `/a/${agency}/admin/library`;
  return (
    <NavLinks
      label="Law"
      className="border-b pb-2"
      items={[
        { href: `${base}/training-set`, label: "Training set" },
        { href: `${base}/law`, label: "Statutes and codes" },
        { href: `${base}/cases`, label: "Cases" },
      ]}
    />
  );
}
