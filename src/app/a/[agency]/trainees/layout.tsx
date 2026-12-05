import { Suspense } from "react";
import { NavLinks } from "@/components/shell/nav-links";
import { requireMembership } from "@/lib/tenant/guards";

export default function TraineesLayout({ children, params }: LayoutProps<"/a/[agency]/trainees">) {
  return (
    <div className="space-y-6">
      <Suspense fallback={<div className="h-9" />}>
        <TraineesNav params={params} />
      </Suspense>
      {children}
    </div>
  );
}

async function TraineesNav({ params }: { params: Promise<{ agency: string }> }) {
  const { agency } = await params;
  const { membership } = await requireMembership(agency, ["admin", "fto"]);
  const base = `/a/${agency}/trainees`;
  return (
    <NavLinks
      label="Trainees"
      items={[
        { href: base, label: "People", exact: true },
        { href: `${base}/results`, label: "Results" },
        { href: `${base}/mastery`, label: "Mastery" },
        ...(membership.role === "admin" ? [{ href: `${base}/reviews`, label: "Review times" }] : []),
      ]}
    />
  );
}
