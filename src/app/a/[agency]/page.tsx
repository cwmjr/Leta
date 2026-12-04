import Link from "next/link";
import { BookOpenCheckIcon, ClipboardCheckIcon, InboxIcon, UsersIcon, type LucideIcon } from "lucide-react";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shell/empty-state";
import { reviewQueue } from "@/lib/scenarios/review";
import { listPairings, listSubmissions } from "@/lib/scenarios/store";
import { requireMembership } from "@/lib/tenant/guards";
import { nowIso } from "@/lib/time";
import { ROLE_LABELS, isStaffRole } from "@/lib/types";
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
  const isAdmin = membership.role === "admin";
  const staff = isStaffRole(membership.role);
  const [submissions, pairings] = await Promise.all([listSubmissions(agency.id, staff ? {} : { userId: user.id }), isAdmin ? listPairings(agency.id) : new Map<string, string[]>()]);
  const queue = reviewQueue(staff ? submissions.filter((s) => s.user_id !== user.id) : submissions, pairings, isAdmin ? { userId: user.id } : null, Date.parse(nowIso()));
  const tests = (n: number) => (n === 1 ? "1 test" : `${n} tests`);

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
      body: staff ? "Scenarios you've assigned, and how trainees are doing." : queue.returned.length ? `${tests(queue.returned.length)} came back to you for changes.` : "Scenarios assigned to you, and your results.",
    },
  ];
  if (staff) {
    tiles.push({ href: `${base}/review`, icon: InboxIcon, title: "Review", body: queue.mine.length ? `${tests(queue.mine.length)} waiting for you.` : "Nothing is waiting for you." });
    tiles.push({
      href: isAdmin ? `${base}/admin/people` : `${base}/trainees`,
      icon: UsersIcon,
      title: isAdmin ? "People" : "My trainees",
      body:
        isAdmin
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
