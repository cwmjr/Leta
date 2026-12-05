"use client";

import { usePathname } from "next/navigation";
import { NavLinks } from "@/components/shell/nav-links";

/** Agency management links; the overview and library provide their own navigation. */
export function AdminNav({ base }: { base: string }) {
  const pathname = usePathname();
  if (pathname === base || pathname.startsWith(`${base}/library`)) return null;
  return (
    <NavLinks
      label="Admin"
      className="border-b pb-2"
      items={[
        { href: base, label: "Manage", exact: true },
        { href: `${base}/people`, label: "People", also: [`${base}/pairings`, `${base}/cohorts`] },
        { href: `${base}/settings`, label: "Settings" },
        { href: `${base}/ai`, label: "AI use" },
        { href: `${base}/activity`, label: "Activity" },
      ]}
    />
  );
}
