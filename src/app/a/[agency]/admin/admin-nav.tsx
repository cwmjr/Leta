"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";

/** On a page reached from More settings, the way back to it. People is a main page of its own, so it has none. */
export function AdminNav({ base }: { base: string }) {
  const pathname = usePathname();
  if (pathname === base || pathname.startsWith(`${base}/people`) || pathname.startsWith(`${base}/pairings`) || pathname.startsWith(`${base}/cohorts`)) return null;
  return (
    <Link href={base} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground hover:underline">
      <ArrowLeftIcon className="size-4" aria-hidden />
      More settings
    </Link>
  );
}
