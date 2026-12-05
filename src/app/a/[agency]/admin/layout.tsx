import { Suspense } from "react";
import { NavLinks } from "@/components/shell/nav-links";

export default function AdminLayout({ children, params }: LayoutProps<"/a/[agency]/admin">) {
  return (
    <div className="space-y-6">
      <Suspense fallback={<div className="h-9" />}>
        <AdminNav params={params} />
      </Suspense>
      {children}
    </div>
  );
}

async function AdminNav({ params }: { params: Promise<{ agency: string }> }) {
  const { agency } = await params;
  const base = `/a/${agency}/admin`;
  return (
    <NavLinks
      label="Admin"
      className="border-b pb-2"
      items={[
        { href: `${base}/people`, label: "People" },
        { href: `${base}/pairings`, label: "FTO pairings" },
        { href: `${base}/cohorts`, label: "Cohorts" },
        { href: `${base}/library`, label: "Library" },
        { href: `${base}/ai`, label: "AI use" },
        { href: `${base}/activity`, label: "Activity" },
        { href: `${base}/settings`, label: "Settings" },
      ]}
    />
  );
}
