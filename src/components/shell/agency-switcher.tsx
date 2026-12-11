"use client";

import Link from "next/link";
import { CheckIcon, ChevronsUpDownIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Option = { slug: string; name: string; roleLabel: string };

export function AgencySwitcher({ current, options, sidebar = false }: { current: Option; options: Option[]; /** In the navy menu: the agency and role, on two lines. */ sidebar?: boolean }) {
  if (sidebar) {
    const label = (
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-sm leading-snug font-medium text-white">{current.name}</span>
        <span className="block text-xs text-sidebar-foreground/70">{current.roleLabel}</span>
      </span>
    );
    if (options.length <= 1) return <div className="rounded-lg bg-sidebar-accent/50 px-3 py-2">{label}</div>;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger className="flex w-full items-center gap-2 rounded-lg bg-sidebar-accent/50 px-3 py-2 outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-sidebar-ring/60" aria-label={`${current.name}: switch agency`}>
          {label}
          <ChevronsUpDownIcon className="size-4 shrink-0 text-sidebar-foreground/70" aria-hidden />
        </DropdownMenuTrigger>
        <Choices current={current} options={options} />
      </DropdownMenu>
    );
  }
  if (options.length <= 1) {
    return <span className="truncate text-sm font-medium">{current.name}</span>;
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "max-w-64 min-w-0 shrink gap-1 px-2")}
      >
        <span className="truncate font-medium">{current.name}</span>
        <ChevronsUpDownIcon className="text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <Choices current={current} options={options} />
    </DropdownMenu>
  );
}

function Choices({ current, options }: { current: Option; options: Option[] }) {
  return (
    <>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Your agencies</DropdownMenuLabel>
          {options.map((option) => (
            <DropdownMenuItem key={option.slug} render={<Link href={`/a/${option.slug}`} />}>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{option.name}</span>
                <span className="text-xs text-muted-foreground">{option.roleLabel}</span>
              </span>
              {option.slug === current.slug && <CheckIcon aria-hidden />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </>
  );
}
