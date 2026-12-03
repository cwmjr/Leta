"use client";

import Link from "next/link";
import { AlertTriangleIcon, FileTextIcon, GavelIcon, ScaleIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { SourceKind, TutorSource } from "@/lib/tutor/refs";

const ICONS: Record<SourceKind, typeof ScaleIcon> = { law: ScaleIcon, case: GavelIcon, policy: FileTextIcon };

const sourceHref = (slug: string | null, s: TutorSource) =>
  !s.id || !slug ? null : s.kind === "law" ? `/a/${slug}/law/sections/${s.id}` : s.kind === "case" ? `/a/${slug}/law/cases/${s.id}` : null;

/** The passages an answer or lesson cites, numbered like its citation chips. */
export function SourceList({ slug, items, anchorFor }: { slug: string | null; items: { number: number; source: TutorSource }[]; anchorFor: (ref: string) => string }) {
  return (
    <ol className="space-y-1.5">
      {items.map(({ number, source }) => {
        const Icon = ICONS[source.kind];
        const href = sourceHref(slug, source);
        return (
          <li key={source.ref} id={anchorFor(source.ref)} className="scroll-mt-28 xl:scroll-mt-20 rounded-lg border bg-background text-sm target:border-primary">
            <details>
              <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-2">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-muted text-xs tabular-nums">{number}</span>
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{source.label}</span>
                  {source.title && <span className="text-muted-foreground"> · {source.title}</span>}
                </span>
                {slug && !source.in_training && <Badge variant="secondary">Outside training set</Badge>}
              </summary>
              <div className="space-y-2 border-t px-3 py-2">
                {source.warnings.map((w) => (
                  <p key={w} className="flex items-start gap-1.5 text-xs text-destructive">
                    <AlertTriangleIcon className="mt-px size-3.5 shrink-0" aria-hidden />
                    {w}
                  </p>
                ))}
                <p className="max-h-72 overflow-y-auto text-xs leading-relaxed whitespace-pre-line text-muted-foreground">
                  {source.text}
                  {source.partial && " …"}
                </p>
                {href && (
                  <Link href={href} className="text-xs font-medium underline">
                    Open {source.kind === "law" ? "the section" : "the case"}
                  </Link>
                )}
              </div>
            </details>
          </li>
        );
      })}
    </ol>
  );
}
