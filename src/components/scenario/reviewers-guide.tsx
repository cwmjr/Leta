"use client";

import { RichText } from "@/components/content/rich-text";
import { SourceList } from "@/components/content/source-list";
import { citedRefs, type TutorSource } from "@/lib/tutor/refs";

const anchorFor = (ref: string) => `guide-${ref.replace(":", "-")}`;

/** What the law and policy call for in a scenario, with its sources. For staff. */
export function ReviewersGuide({ slug, guide, sources }: { slug: string; guide: string; sources: TutorSource[] }) {
  const byRef = new Map(sources.map((s) => [s.ref, s]));
  const order = citedRefs(guide);
  return (
    <div className="space-y-4">
      <RichText text={guide} sources={byRef} order={order} anchorFor={anchorFor} />
      <SourceList
        slug={slug}
        items={order.flatMap((ref, i) => {
          const source = byRef.get(ref);
          return source ? [{ number: i + 1, source }] : [];
        })}
        anchorFor={anchorFor}
      />
    </div>
  );
}
