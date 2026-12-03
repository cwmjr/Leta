"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { MODULE_STATUS_LABELS, type ModuleStatus } from "@/lib/learn/types";
import type { ActionState } from "@/lib/types";
import { OrderButtons, useOrder } from "./order-buttons";

export type ModuleRow = { id: string; title: string; category: string; status: ModuleStatus; lessons: number; live: number; drafts: number };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function ModuleList({ slug, modules, reorder }: { slug: string; modules: ModuleRow[]; reorder: (ids: string[]) => Promise<ActionState> }) {
  const { ordered, move, pending } = useOrder(modules, reorder);
  return (
    <ul className="divide-y rounded-xl border">
      {ordered.map((m, i) => (
        <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
          <div className="min-w-48 flex-1">
            <Link href={`/a/${slug}/studio/modules/${m.id}`} className="font-medium hover:underline">
              {m.title}
            </Link>
            <p className="text-xs text-muted-foreground">
              {[m.category, plural(m.lessons, "lesson"), m.lessons > 0 && `${m.live} published`, m.drafts > 0 && `${plural(m.drafts, "draft")} to review`].filter(Boolean).join(" · ")}
            </p>
          </div>
          <Badge variant={m.status === "published" ? "default" : "secondary"}>{MODULE_STATUS_LABELS[m.status]}</Badge>
          <OrderButtons index={i} count={ordered.length} label={m.title} move={move} disabled={pending} />
        </li>
      ))}
    </ul>
  );
}
