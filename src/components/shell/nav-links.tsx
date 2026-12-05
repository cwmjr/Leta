"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type NavItem = { href: string; label: string; exact?: boolean; /** Other addresses that belong to it. */ also?: string[]; /** Addresses under it that belong elsewhere. */ not?: string[] };

export const isActive = (item: NavItem, pathname: string) =>
  ((item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`)) && !item.not?.some((n) => pathname.startsWith(n))) ||
  !!item.also?.some((a) => pathname === a || pathname.startsWith(`${a}/`));

export function NavLinks({ items, className, label = "Main" }: { items: NavItem[]; className?: string; /** Tells this navigation from the others on the page. */ label?: string }) {
  const pathname = usePathname();
  return (
    <nav className={cn("flex items-center gap-1 overflow-x-auto [scrollbar-width:none]", className)} aria-label={label}>
      {items.map((item) => {
        const active = isActive(item, pathname);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
              active && "bg-muted font-medium text-foreground",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
