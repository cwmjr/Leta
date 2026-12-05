"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CheckIcon, ChevronDownIcon, MenuIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { NavLinks, isActive, type NavItem } from "./nav-links";

/**
 * The header's navigation: a row of links on wide screens, and a menu named after where you are
 * on narrow ones, so nothing is cut off or has to be scrolled sideways.
 */
export function MainNav({ items, wide = "xl" }: { items: NavItem[]; /** From which width the links fit in a row. */ wide?: "md" | "xl" }) {
  const pathname = usePathname();
  const current = items.find((item) => isActive(item, pathname));
  return (
    <>
      <NavLinks items={items} className={cn("ml-2 hidden", wide === "xl" ? "xl:flex" : "md:flex")} />
      <nav aria-label="Main" className={cn("min-w-0", wide === "xl" ? "xl:hidden" : "md:hidden")}>
        <DropdownMenu>
          <DropdownMenuTrigger className={cn(buttonVariants({ variant: "outline", size: "sm" }), "max-w-40 gap-1.5")}>
            <MenuIcon aria-hidden />
            <span className="truncate">{current?.label ?? "Menu"}</span>
            <ChevronDownIcon className="text-muted-foreground" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            {items.map((item) => {
              const active = item === current;
              return (
                <DropdownMenuItem key={item.href} render={<Link href={item.href} aria-current={active ? "page" : undefined} />} className={cn("py-2", active && "font-medium")}>
                  <span className="flex-1">{item.label}</span>
                  {active && <CheckIcon aria-hidden />}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </nav>
    </>
  );
}
