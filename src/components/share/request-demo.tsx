"use client";

import { usePathname } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Where a demo link's visitor asks for a demo, saying which link they came from. */
function useRequestHref() {
  const token = /^\/share\/([A-Za-z0-9_-]{43})/.exec(usePathname())?.[1];
  return `/request-demo?from=share${token ? `&link=${token}` : ""}`;
}

// Links to /request-demo are full page loads, so the form's bot check is ready there (src/instrumentation-client.ts).

/** For the demo pages' header. */
export function RequestDemoLink({ className }: { className?: string }) {
  return (
    <a href={useRequestHref()} className={cn(buttonVariants({ size: "sm" }), className)}>
      Request a demo
    </a>
  );
}

/** After a demo lesson or module: what the visitor just tried, with their own agency's material. */
export function RequestDemoPanel() {
  return (
    <aside aria-labelledby="demo-cta-title" className="mt-10 flex flex-wrap items-center gap-4 rounded-xl border border-primary/30 bg-primary/5 p-5">
      <div className="min-w-60 flex-1 space-y-1">
        <h2 id="demo-cta-title" className="font-semibold">
          Want This for Your Agency?
        </h2>
        <p className="text-sm text-muted-foreground">
          Elassan builds lessons and scenarios like this from your own policy manual, forms and state law, and your FTOs score
          the work. We&apos;ll show you how.
        </p>
      </div>
      <a href={useRequestHref()} className={buttonVariants({})}>
        Request a demo
      </a>
    </aside>
  );
}
