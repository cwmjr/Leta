"use client";

import { useCallback, useId, useMemo } from "react";
import { AlertTriangleIcon } from "lucide-react";
import { RichText } from "@/components/content/rich-text";
import { SourceList } from "@/components/content/source-list";
import { citedRefs, type TutorSource } from "@/lib/tutor/refs";

type Props = { slug: string; text: string; sources: ReadonlyMap<string, TutorSource>; streaming: boolean };

/** A tutor answer: Markdown with citation chips and diagrams, then the passages it cites. */
export function TutorAnswer({ slug, text, sources, streaming }: Props) {
  const id = useId();
  const refs = useMemo(() => citedRefs(text), [text]);
  const supported = refs.flatMap((ref, i) => {
    const source = sources.get(ref);
    return source ? [{ number: i + 1, source }] : [];
  });
  const anchorFor = useCallback((ref: string) => `${id}-${ref.replace(":", "-")}`, [id]);

  return (
    <div className="space-y-4">
      <RichText text={text} sources={sources} anchorFor={anchorFor} streaming={streaming} diagramLabel="Diagram from the tutor" />
      {!streaming && supported.length > 0 && (
        <section aria-label="Sources">
          <h3 className="mb-2 text-xs font-medium text-muted-foreground">Sources</h3>
          <SourceList slug={slug} items={supported} anchorFor={anchorFor} />
        </section>
      )}
      {!streaming && refs.length === 0 && text.length > 400 && (
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <AlertTriangleIcon className="mt-px size-3.5 shrink-0" aria-hidden />
          This answer cites no sources from your agency&apos;s library. Check it before relying on it.
        </p>
      )}
    </div>
  );
}
