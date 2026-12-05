import Link from "next/link";
import { requireMembership } from "@/lib/tenant/guards";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { PageHeader } from "@/components/shell/empty-state";

export default function AdminIndex({ params }: PageProps<"/a/[agency]/admin">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminIndexContent params={params} />
    </Suspense>
  );
}

async function AdminIndexContent({ params }: Pick<PageProps<"/a/[agency]/admin">, "params">) {
  const { agency } = await params;
  await requireMembership(agency, ["admin"]);
  const base = `/a/${agency}`;
  const destinations = [
    { href: `${base}/studio`, label: "Studio", description: "Build lessons and scenarios, and review content checks." },
    { href: `${base}/admin/library`, label: "Library", description: "Manage the documents, forms, and law used for training." },
    { href: `${base}/admin/people`, label: "Members and access", description: "Invite people, assign FTOs, and manage cohorts." },
    { href: `${base}/admin/settings`, label: "Agency settings", description: "Manage the agency profile, permissions, and support access." },
    { href: `${base}/admin/ai`, label: "AI use", description: "Check usage and the agency budget." },
    { href: `${base}/admin/activity`, label: "Activity", description: "See recent changes across the agency." },
  ];
  return (
    <>
      <PageHeader title="Manage" />
      <ul className="max-w-2xl divide-y rounded-xl border">
        {destinations.map(({ href, label, description }) => (
          <li key={href}>
            <Link href={href} className="block px-4 py-3 hover:bg-muted/50">
              <span className="block font-medium">{label}</span>
              <span className="text-sm text-muted-foreground">{description}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
