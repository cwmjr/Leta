import { Suspense } from "react";
import { AgencySwitcher } from "@/components/shell/agency-switcher";
import { SkipLink } from "@/components/shell/skip-link";
import { Sidebar, type SideItem } from "@/components/shell/sidebar";
import { SidebarSkeleton } from "@/components/shell/sidebar-skeleton";
import { UserMenu } from "@/components/shell/user-menu";
import { getMyMemberships, isPlatformAdmin } from "@/lib/auth/dal";
import { getAgencyContext } from "@/lib/tenant/guards";
import { ROLE_LABELS, canBuildTraining, type Agency, type MemberRole } from "@/lib/types";

export default function AgencyLayout({ children, params }: LayoutProps<"/a/[agency]">) {
  return (
    <div className="flex min-h-dvh flex-1 flex-col lg:flex-row">
      <SkipLink />
      <Suspense fallback={<SidebarSkeleton />}>
        <AgencySidebar params={params} />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col">
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 outline-none sm:px-6 lg:px-10">
          {children}
        </main>
        <footer className="mx-auto w-full max-w-6xl px-4 py-6 text-xs text-muted-foreground sm:px-6 lg:px-10">
          Training use only. Never enter real case information or criminal justice information.
        </footer>
      </div>
    </div>
  );
}

/**
 * What each role gets in the menu: a few main pages, then, smaller, lookups and settings. Admins build training,
 * invite people, review and see results; FTOs review and look after their trainees; trainees do their work.
 */
function menuFor(base: string, role: MemberRole, agency: Pick<Agency, "settings">): { primary: SideItem[]; secondary: SideItem[] } {
  const law: SideItem = { href: `${base}/law`, label: "Law and tutor", icon: "law", also: [`${base}/tutor`] };
  const preview: SideItem = { href: `${base}/learn`, label: "Trainee view", icon: "preview" };
  if (role === "admin") {
    return {
      primary: [
        { href: `${base}/build`, label: "Build", icon: "build", also: [`${base}/studio`, `${base}/admin/library`] },
        { href: `${base}/admin/people`, label: "People", icon: "people" },
        { href: `${base}/review`, label: "Review", icon: "review" },
        { href: `${base}/trainees`, label: "Results", icon: "results", also: [`${base}/test`] },
      ],
      secondary: [law, preview, { href: `${base}/admin`, label: "More settings", icon: "settings", exact: true, also: [`${base}/admin/settings`, `${base}/admin/ai`, `${base}/admin/activity`] }],
    };
  }
  if (role === "fto") {
    return {
      primary: [
        { href: base, label: "Home", icon: "home", exact: true },
        { href: `${base}/review`, label: "Review", icon: "review" },
        { href: `${base}/trainees`, label: "My trainees", icon: "people", also: [`${base}/test`] },
        ...(canBuildTraining(agency, role) ? [{ href: `${base}/build/training`, label: "Create training", icon: "create" as const, also: [`${base}/studio`] }] : []),
      ],
      secondary: [law, preview],
    };
  }
  return {
    primary: [
      // Their assignments are on Home, and a scenario they're working on belongs there too.
      { href: base, label: "Home", icon: "home", exact: true, also: [`${base}/test`] },
      { href: `${base}/learn`, label: "Learn", icon: "learn", also: [`${base}/practice`] },
      { href: `${base}/results`, label: "Results", icon: "results" },
      { ...law, label: "Law" },
    ],
    secondary: [],
  };
}

async function AgencySidebar({ params }: { params: Promise<{ agency: string }> }) {
  const { agency: slug } = await params;
  const [{ user, agency, membership }, memberships, platformAdmin] = await Promise.all([getAgencyContext(slug), getMyMemberships(), isPlatformAdmin()]);
  const base = `/a/${agency.slug}`;
  const { primary, secondary } = menuFor(base, membership.role, agency);
  const options = memberships
    .filter((m) => m.agency.status === "active")
    .map((m) => ({ slug: m.agency.slug, name: m.agency.name, roleLabel: ROLE_LABELS[m.role] }));
  const current = { slug: agency.slug, name: agency.name, roleLabel: ROLE_LABELS[membership.role] };
  // An agency's brand color, a dark one by the settings' own advice, is its menu's color.
  const brand = agency.primary_color
    ? ({ "--sidebar": agency.primary_color, "--sidebar-accent": `color-mix(in oklch, ${agency.primary_color}, white 14%)` } as React.CSSProperties)
    : undefined;

  return (
    <Sidebar
      style={brand}
      home={base}
      context={
        <div className="space-y-2">
          <AgencySwitcher sidebar current={current} options={options.length ? options : [current]} />
          {agency.is_demo && <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900">DEMO</span>}
        </div>
      }
      primary={primary}
      secondary={secondary}
      account={<UserMenu sidebar name={user.fullName} email={user.email} isPlatformAdmin={platformAdmin} />}
    />
  );
}
