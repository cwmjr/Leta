import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { SkipLink } from "@/components/shell/skip-link";
import { NavLinks } from "@/components/shell/nav-links";
import { UserMenu } from "@/components/shell/user-menu";
import { requirePlatformAdmin } from "@/lib/auth/dal";

export default function PlatformLayout({ children }: LayoutProps<"/platform">) {
  return (
    <div className="flex flex-1 flex-col">
      <SkipLink />
      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link href="/platform" className="shrink-0">
            <Logo />
          </Link>
          <Separator orientation="vertical" className="h-5" />
          <span className="text-sm font-medium">Platform admin</span>
          <Suspense fallback={null}>
            <NavLinks
              className="ml-2"
              items={[
                { href: "/platform", label: "Agencies", exact: true },
                { href: "/platform/law", label: "Shared law" },
                { href: "/platform/cases", label: "Shared cases" },
                { href: "/platform/share", label: "Public links" },
              ]}
            />
          </Suspense>
          <div className="flex-1" />
          <Suspense fallback={<Skeleton className="size-8 rounded-full" />}>
            <PlatformUser />
          </Suspense>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 outline-none sm:px-6">
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>{children}</Suspense>
      </main>
    </div>
  );
}

async function PlatformUser() {
  const user = await requirePlatformAdmin();
  return <UserMenu name={user.fullName} email={user.email} isPlatformAdmin />;
}
