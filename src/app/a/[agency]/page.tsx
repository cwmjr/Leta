import Link from "next/link";
import { BookOpenCheckIcon, ClipboardCheckIcon, UsersIcon, type LucideIcon } from "lucide-react";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { ROLE_LABELS } from "@/lib/types";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export default function AgencyHome({ params }: PageProps<"/a/[agency]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AgencyHomeContent params={params} />
    </Suspense>
  );
}

async function AgencyHomeContent({ params }: Pick<PageProps<"/a/[agency]">, "params">) {
  const { agency: slug } = await params;
  const { user, agency, membership } = await requireMembership(slug);
  const base = `/a/${agency.slug}`;

  const tiles: { href: string; icon: LucideIcon; title: string; body: string }[] = [
    {
      href: `${base}/learn`,
      icon: BookOpenCheckIcon,
      title: "Learn",
      body: "Modules on report writing, forms, procedure, statutes and case law.",
    },
    {
      href: `${base}/test`,
      icon: ClipboardCheckIcon,
      title: "Test",
      body: "Scenarios assigned to you, and your results.",
    },
  ];
  if (membership.role !== "trainee") {
    tiles.push({
      href: membership.role === "admin" ? `${base}/admin/people` : `${base}/trainees`,
      icon: UsersIcon,
      title: membership.role === "admin" ? "People" : "My trainees",
      body:
        membership.role === "admin"
          ? "Invite FTOs and trainees, pair them, and organize cohorts."
          : "The trainees you supervise.",
    });
  }

  return (
    <>
      <PageHeader
        title={`Welcome${user.fullName ? `, ${user.fullName.split(" ")[0]}` : ""}`}
        description={`${agency.name} · ${ROLE_LABELS[membership.role]}`}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.map(({ href, icon: Icon, title, body }) => (
          <Link key={href} href={href} className="group">
            <Card className="h-full transition-colors group-hover:border-primary/40">
              <CardHeader>
                <Icon className="size-5 text-primary" aria-hidden />
                <CardTitle className="pt-2">{title}</CardTitle>
                <CardDescription>{body}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}
