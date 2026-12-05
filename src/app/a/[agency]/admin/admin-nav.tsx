"use client";

import { usePathname } from "next/navigation";
import { NavLinks } from "@/components/shell/nav-links";

/** Admin's tabs. The library has a top tab of its own, so they don't show there. */
export function AdminNav({ base }: { base: string }) {
  const pathname = usePathname();
  if (pathname.startsWith(`${base}/library`)) return null;
  return (
    <NavLinks
      label="Admin"
      className="border-b pb-2"
      items={[
        { href: `${base}/people`, label: "People", also: [`${base}/pairings`, `${base}/cohorts`] },
        { href: `${base}/settings`, label: "Settings" },
        { href: `${base}/ai`, label: "AI use" },
        { href: `${base}/activity`, label: "Activity" },
      ]}
    />
  );
}
