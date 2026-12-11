"use client";

import Link from "next/link";
import { KeyRoundIcon, LogOutIcon, MailIcon, RepeatIcon, ShieldIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function initials(name: string, email: string) {
  const source = name.trim() || email;
  const parts = source.split(/[\s@.]+/).filter(Boolean);
  return (parts[0]?.[0] ?? "?").toUpperCase() + (parts[1]?.[0] ?? "").toUpperCase();
}

export function UserMenu({
  name,
  email,
  isPlatformAdmin,
  sidebar = false,
}: {
  name: string;
  email: string;
  isPlatformAdmin: boolean;
  /** At the bottom of the navy menu: the name shows, and the menu opens upward. */
  sidebar?: boolean;
}) {
  return (
    <DropdownMenu>
      {sidebar ? (
        <DropdownMenuTrigger
          className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left outline-none hover:bg-sidebar-accent/60 focus-visible:ring-3 focus-visible:ring-sidebar-ring/60"
          aria-label={`Account menu, ${name || email}`}
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sidebar-accent text-xs font-medium text-white">
            {initials(name, email)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-white">{name || email}</span>
            <span className="block truncate text-xs text-sidebar-foreground/70">Account and sign out</span>
          </span>
        </DropdownMenuTrigger>
      ) : (
        <DropdownMenuTrigger
          className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "rounded-full")}
          aria-label={`Account menu, ${initials(name, email)}`}
        >
          <span className="grid size-8 place-items-center rounded-full bg-muted text-xs font-medium">
            {initials(name, email)}
          </span>
        </DropdownMenuTrigger>
      )}
      <DropdownMenuContent align={sidebar ? "start" : "end"} side={sidebar ? "top" : undefined} className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="font-normal">
            <span className="block truncate text-sm font-medium text-foreground">{name || email}</span>
            {name && <span className="block truncate text-xs text-muted-foreground">{email}</span>}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link href="/select-agency" />}>
          <RepeatIcon aria-hidden />
          Switch agency
        </DropdownMenuItem>
        {isPlatformAdmin && (
          <DropdownMenuItem render={<Link href="/platform" />}>
            <ShieldIcon aria-hidden />
            Platform admin
          </DropdownMenuItem>
        )}
        <DropdownMenuItem render={<Link href="/account/notifications" />}>
          <MailIcon aria-hidden />
          Email notices
        </DropdownMenuItem>
        <DropdownMenuItem render={<Link href="/account/set-password" />}>
          <KeyRoundIcon aria-hidden />
          Change password
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <form action="/auth/signout" method="post">
          <DropdownMenuItem nativeButton render={<button type="submit" className="w-full" />}>
            <LogOutIcon aria-hidden />
            Sign out
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
