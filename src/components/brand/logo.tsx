import { ShieldCheckIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** `light` for the navy menu, where the mark is amber and the name white. */
export function Logo({ className, tone = "dark" }: { className?: string; tone?: "dark" | "light" }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", tone === "light" && "text-white", className)}>
      <span className={cn("grid size-7 place-items-center rounded-md", tone === "light" ? "bg-sidebar-primary text-sidebar-primary-foreground" : "bg-primary text-primary-foreground")}>
        <ShieldCheckIcon className="size-4" aria-hidden />
      </span>
      Elassan
    </span>
  );
}
