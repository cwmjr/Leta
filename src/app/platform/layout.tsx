import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { SkipLink } from "@/components/shell/skip-link";
import { Sidebar } from "@/components/shell/sidebar";
import { SidebarSkeleton } from "@/components/shell/sidebar-skeleton";
import { UserMenu } from "@/components/shell/user-menu";
import { requirePlatformAdmin } from "@/lib/auth/dal";

export default function PlatformLayout({ children }: LayoutProps<"/platform">) {
  return (
    <div className="flex min-h-dvh flex-1 flex-col lg:flex-row">
      <SkipLink />
      <Suspense fallback={<SidebarSkeleton />}>
        <PlatformSidebar />
      </Suspense>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 py-8 outline-none sm:px-6 lg:px-10">
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>{children}</Suspense>
      </main>
    </div>
  );
}

async function PlatformSidebar() {
  const user = await requirePlatformAdmin();
  return (
    <Sidebar
      home="/platform"
      context={
        <div className="rounded-lg bg-sidebar-accent/50 px-3 py-2">
          <span className="block text-sm font-medium text-white">Platform admin</span>
          <span className="block text-xs text-sidebar-foreground/70">Every agency, and the shared law</span>
        </div>
      }
      primary={[
        { href: "/platform", label: "Agencies", icon: "agencies", exact: true, also: ["/platform/agencies"] },
        { href: "/platform/requests", label: "Demo requests", icon: "inbox" },
        { href: "/platform/law", label: "Shared law", icon: "law", also: ["/platform/cases"] },
        { href: "/platform/share", label: "Public links", icon: "link" },
      ]}
      account={<UserMenu sidebar name={user.fullName} email={user.email} isPlatformAdmin />}
    />
  );
}
