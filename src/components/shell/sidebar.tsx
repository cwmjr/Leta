"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import {
  BookOpenIcon,
  Building2Icon,
  ChartColumnIcon,
  ClipboardCheckIcon,
  EyeIcon,
  HammerIcon,
  HouseIcon,
  InboxIcon,
  LinkIcon,
  MenuIcon,
  ScaleIcon,
  SettingsIcon,
  SparklesIcon,
  UsersIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { isActive, type NavItem } from "./nav-links";

// Icons by name: the server says which, since it can't hand a component to the browser.
const ICONS = {
  build: HammerIcon,
  people: UsersIcon,
  review: ClipboardCheckIcon,
  results: ChartColumnIcon,
  law: ScaleIcon,
  preview: EyeIcon,
  settings: SettingsIcon,
  home: HouseIcon,
  learn: BookOpenIcon,
  create: SparklesIcon,
  agencies: Building2Icon,
  inbox: InboxIcon,
  link: LinkIcon,
} satisfies Record<string, LucideIcon>;
export type IconName = keyof typeof ICONS;

export type SideItem = NavItem & { icon: IconName };

type Props = {
  /** Where the logo goes. */
  home: string;
  /** Under the logo: the agency, or what part of Elassan this is. */
  context?: React.ReactNode;
  /** Each role's few main pages. */
  primary: SideItem[];
  /** Smaller, under a line: lookups and settings. */
  secondary?: SideItem[];
  /** At the bottom: who's signed in. */
  account: React.ReactNode;
  /** An agency's own menu color, as custom properties. */
  style?: React.CSSProperties;
};

/**
 * The navy menu down the left on wide screens, with the page you're on picked out. On narrow screens, a navy bar
 * with a Menu button that slides the same menu in from the left.
 */
export function Sidebar(props: Props) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [shownAt, setShownAt] = useState(pathname);
  const current = [...props.primary, ...(props.secondary ?? [])].find((item) => isActive(item, pathname));
  // Going somewhere closes the menu.
  if (shownAt !== pathname) {
    setShownAt(pathname);
    setOpen(false);
  }

  return (
    <>
      <div style={props.style} className="sticky top-0 z-30 flex h-14 items-center gap-3 bg-sidebar px-4 text-sidebar-foreground lg:hidden">
        <Dialog.Root open={open} onOpenChange={setOpen}>
          <Dialog.Trigger className="inline-flex h-9 items-center gap-2 rounded-lg px-2.5 text-sm font-medium text-white outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-sidebar-ring/60">
            <MenuIcon className="size-5" aria-hidden />
            Menu
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40 duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
            <Dialog.Popup style={props.style} className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-sidebar text-sidebar-foreground shadow-xl outline-none duration-200 data-open:animate-in data-open:slide-in-from-left data-closed:animate-out data-closed:slide-out-to-left">
              <Dialog.Title className="sr-only">Menu</Dialog.Title>
              <Dialog.Close className="absolute top-3 right-3 grid size-9 place-items-center rounded-lg text-white outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-sidebar-ring/60" aria-label="Close the menu">
                <XIcon className="size-5" aria-hidden />
              </Dialog.Close>
              <Panel {...props} pathname={pathname} />
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
        <span className="min-w-0 truncate text-sm font-medium text-white">{current?.label}</span>
        <div className="flex-1" />
        <Link href={props.home} aria-label="Elassan home" className="shrink-0">
          <Logo tone="light" />
        </Link>
      </div>
      <aside style={props.style} className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col overflow-y-auto bg-sidebar text-sidebar-foreground lg:flex">
        <Panel {...props} pathname={pathname} />
      </aside>
    </>
  );
}

function Panel({ home, context, primary, secondary, account, pathname }: Omit<Props, "style"> & { pathname: string }) {
  return (
    <div className="flex min-h-full flex-1 flex-col gap-6 px-3 py-5">
      <div className="space-y-4 px-2">
        <Link href={home} aria-label="Elassan home" className="inline-block rounded-md outline-none focus-visible:ring-3 focus-visible:ring-sidebar-ring/60">
          <Logo tone="light" />
        </Link>
        {context}
      </div>
      <nav aria-label="Main" className="space-y-6">
        <Items items={primary} pathname={pathname} />
        {secondary && secondary.length > 0 && (
          <div className="space-y-2 border-t border-sidebar-border pt-4">
            <Items items={secondary} pathname={pathname} small />
          </div>
        )}
      </nav>
      <div className="flex-1" />
      <div className="border-t border-sidebar-border pt-4">{account}</div>
    </div>
  );
}

function Items({ items, pathname, small }: { items: SideItem[]; pathname: string; small?: boolean }) {
  return (
    <ul className="space-y-1">
      {items.map((item) => {
        const active = isActive(item, pathname);
        const Icon = ICONS[item.icon];
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex items-center gap-3 rounded-lg px-3 outline-none transition-colors focus-visible:ring-3 focus-visible:ring-sidebar-ring/60",
                small ? "py-1.5 text-sm" : "py-2.5 text-[0.95rem] font-medium",
                active
                  ? "bg-sidebar-accent text-sidebar-accent-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-1 before:rounded-full before:bg-sidebar-primary"
                  : small
                    ? "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-white"
                    : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-white",
              )}
            >
              <Icon className={cn("shrink-0", small ? "size-4" : "size-5", active ? "text-sidebar-primary" : "opacity-80")} aria-hidden />
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
