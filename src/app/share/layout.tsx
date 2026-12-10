import type { Metadata } from "next";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { buttonVariants } from "@/components/ui/button";
import { RequestDemoLink } from "@/components/share/request-demo";

export const metadata: Metadata = {
  title: "Training Demo",
  // The link is the only way in: search engines shouldn't list it, or follow it anywhere.
  robots: { index: false, follow: false, noarchive: true, nocache: true },
};

/** Pages anyone with a link can open. They lead nowhere else in Elassan but the form for requesting a demo. */
export default function ShareLayout({ children }: LayoutProps<"/share">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-4xl items-center gap-3 px-4 sm:px-6">
          <Logo />
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900">DEMO</span>
          <div className="flex-1" />
          {/* It reads which link this is from the address, which isn't known until the page is asked for. */}
          <Suspense
            fallback={
              <a href="/request-demo?from=share" className={buttonVariants({ size: "sm" })}>
                Request a demo
              </a>
            }
          >
            <RequestDemoLink />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">{children}</main>
      <footer className="mx-auto w-full max-w-4xl space-y-1 px-4 py-6 text-xs text-muted-foreground sm:px-6">
        <p>A demonstration of Elassan, a training platform for law enforcement agencies. Its people, places, policy and forms are made up.</p>
        <p>Don&apos;t enter real case information or criminal justice information. Your answers aren&apos;t kept; your progress is saved only in this browser.</p>
      </footer>
    </div>
  );
}
