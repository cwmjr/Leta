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

export function AgencySwitcher({ current, options }: { current: Option; options: Option[] }) {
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
    </DropdownMenu>
  );
}
