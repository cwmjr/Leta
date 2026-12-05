"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isActive, type NavItem } from "./nav-links";

export type NavGroup = { title?: string; items: NavItem[] };

/** A section's own pages in a few named groups: down the side on wide screens, a menu on narrow ones. */
export function SectionNav({ label, groups }: { label: string; groups: NavGroup[] }) {
  const pathname = usePathname();
  const all = groups.flatMap((g) => g.items);
  const current = all.find((item) => isActive(item, pathname));
  return (
    <nav aria-label={label}>
      <div className="hidden space-y-5 lg:block">
        {groups.map((g, i) => (
          <div key={g.title ?? i} className="space-y-1">
            {g.title && <p className="px-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">{g.title}</p>}
            <ul className="space-y-0.5">
              {g.items.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={item === current ? "page" : undefined}
                    className={cn("block rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground", item === current && "bg-muted font-medium text-foreground")}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="lg:hidden">
        <DropdownMenu>
          <DropdownMenuTrigger className={cn(buttonVariants({ variant: "outline", size: "sm" }), "gap-1.5")}>
            <span className="text-muted-foreground">{label}:</span>
            <span className="font-medium">{current?.label ?? "Overview"}</span>
            <ChevronDownIcon className="text-muted-foreground" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            {groups.map((g, i) => (
              <DropdownMenuGroup key={g.title ?? i}>
                {g.title && <DropdownMenuLabel>{g.title}</DropdownMenuLabel>}
                {g.items.map((item) => (
                  <DropdownMenuItem key={item.href} render={<Link href={item.href} aria-current={item === current ? "page" : undefined} />} className="py-2">
                    <span className="flex-1">{item.label}</span>
                    {item === current && <CheckIcon aria-hidden />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </nav>
  );
}
