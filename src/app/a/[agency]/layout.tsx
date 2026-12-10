import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { AgencySwitcher } from "@/components/shell/agency-switcher";
import { SkipLink } from "@/components/shell/skip-link";
import { MainNav } from "@/components/shell/main-nav";
import type { NavItem } from "@/components/shell/nav-links";
import { UserMenu } from "@/components/shell/user-menu";
import { getMyMemberships, isPlatformAdmin } from "@/lib/auth/dal";
import { getAgencyContext } from "@/lib/tenant/guards";
import { ROLE_LABELS, canBuildTraining, isStaffRole } from "@/lib/types";

export default function AgencyLayout({ children, params }: LayoutProps<"/a/[agency]">) {
  return (
    <div className="flex flex-1 flex-col">
      <SkipLink />
      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
        <Suspense fallback={<HeaderSkeleton />}>
          <AgencyHeader params={params} />
        </Suspense>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 outline-none sm:px-6">{children}</main>
      <footer className="mx-auto w-full max-w-6xl px-4 py-6 text-xs text-muted-foreground sm:px-6">
        Training use only. Never enter real case information or criminal justice information.
      </footer>
    </div>
  );
}

function HeaderSkeleton() {
  return (
    <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:px-6">
      <Skeleton className="h-6 w-24" />
      <Skeleton className="h-5 w-40" />
      <div className="flex-1" />
      <Skeleton className="size-8 rounded-full" />
    </div>
  );
}

async function AgencyHeader({ params }: { params: Promise<{ agency: string }> }) {
  const { agency: slug } = await params;
  const [{ user, agency, membership }, memberships, platformAdmin] = await Promise.all([
    getAgencyContext(slug),
    getMyMemberships(),
    isPlatformAdmin(),
  ]);

  const base = `/a/${agency.slug}`;
  const law: NavItem = { href: `${base}/law`, label: "Law", also: [`${base}/tutor`] };
  const items: NavItem[] = isStaffRole(membership.role)
    ? [
        { href: base, label: "Home", exact: true },
        { href: `${base}/review`, label: "Review" },
        { href: `${base}/trainees`, label: "Trainees" },
        { href: `${base}/test`, label: "Assignments" },
        // Admins, and FTOs the agency lets build training.
        ...(canBuildTraining(agency, membership.role) ? [{ href: `${base}/studio`, label: "Studio" }] : []),
        { href: `${base}/learn`, label: "Learn" },
        law,
        ...(membership.role === "admin" ? [{ href: `${base}/admin`, label: "Manage" }] : []),
      ]
    : [
        // Their assignments are on Home, and a scenario they're working on belongs there too.
        { href: base, label: "Home", exact: true, also: [`${base}/test`] },
        { href: `${base}/learn`, label: "Lessons" },
        { href: `${base}/practice`, label: "Practice" },
        { href: `${base}/results`, label: "Results" },
        law,
      ];

  const options = memberships
    .filter((m) => m.agency.status === "active")
    .map((m) => ({ slug: m.agency.slug, name: m.agency.name, roleLabel: ROLE_LABELS[m.role] }));
  const current = { slug: agency.slug, name: agency.name, roleLabel: ROLE_LABELS[membership.role] };

  return (
    <div
      style={agency.primary_color ? ({ "--primary": agency.primary_color } as React.CSSProperties) : undefined}
    >
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 sm:gap-3 sm:px-6">
        <Link href={base} aria-label={`Elassan, ${agency.name} home`} className="shrink-0">
          <Logo />
        </Link>
        <Separator orientation="vertical" className="h-5" />
        <AgencySwitcher current={current} options={options.length ? options : [current]} />
        {agency.is_demo && (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900">
            DEMO
          </span>
        )}
        <MainNav items={items} />
        <div className="flex-1" />
        <UserMenu name={user.fullName} email={user.email} isPlatformAdmin={platformAdmin} />
      </div>
    </div>
  );
}
