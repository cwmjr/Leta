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
}: {
  name: string;
  email: string;
  isPlatformAdmin: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "rounded-full")}
        aria-label={`Account menu, ${initials(name, email)}`}
      >
        <span className="grid size-8 place-items-center rounded-full bg-muted text-xs font-medium">
          {initials(name, email)}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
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
