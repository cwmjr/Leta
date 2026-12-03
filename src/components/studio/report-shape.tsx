"use client";

import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { newBlockId } from "@/lib/learn/blocks";
import type { ReportCriterion, ReportSection } from "@/lib/scenarios/content";
import { AddButton, RemoveButton, replace } from "./bits";

function moved<T>(items: T[], from: number, to: number): T[] {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** Buttons that move something up and down a list. */
export function MoveButtons({ index, count, label, onMove }: { index: number; count: number; label: string; onMove: (to: number) => void }) {
  return (
    <>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(index - 1)}>
        <ArrowUpIcon aria-hidden />
      </Button>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${label} down`} disabled={index === count - 1} onClick={() => onMove(index + 1)}>
        <ArrowDownIcon aria-hidden />
      </Button>
    </>
  );
}

/** The sections of a report, for a report type or one scenario. */
export function SectionsEditor({ sections, onChange }: { sections: ReportSection[]; onChange: (sections: ReportSection[]) => void }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Sections</p>
      {sections.map((s, i) => (
        <div key={s.id} className="space-y-2 rounded-lg border bg-background p-3">
          <div className="flex items-center gap-1">
            <Input aria-label={`Section ${i + 1}`} value={s.title} maxLength={120} placeholder="Narrative" onChange={(e) => onChange(replace(sections, s, { title: e.target.value }))} />
            <MoveButtons index={i} count={sections.length} label={s.title || `section ${i + 1}`} onMove={(to) => onChange(moved(sections, i, to))} />
            <RemoveButton label={`Remove ${s.title || `section ${i + 1}`}`} onClick={() => onChange(sections.filter((x) => x !== s))} />
          </div>
          <Textarea aria-label={`What goes in ${s.title || `section ${i + 1}`}`} rows={1} maxLength={2000} value={s.guidance} placeholder="What goes here. Trainees see this while they write." onChange={(e) => onChange(replace(sections, s, { guidance: e.target.value }))} />
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" className="size-3.5 accent-primary" checked={s.required} onChange={(e) => onChange(replace(sections, s, { required: e.target.checked }))} />
            Can&apos;t be left empty
          </label>
        </div>
      ))}
      <AddButton disabled={sections.length >= 20} onClick={() => onChange([...sections, { id: newBlockId(), title: "", guidance: "", required: false }])}>
        Add section
      </AddButton>
    </div>
  );
}

/** What a report is graded on, with points. */
export function CriteriaEditor({ criteria, onChange }: { criteria: ReportCriterion[]; onChange: (criteria: ReportCriterion[]) => void }) {
  const total = criteria.reduce((n, c) => n + c.points, 0);
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">
        Graded on <span className="font-normal text-muted-foreground">({total} points)</span>
      </p>
      {criteria.map((c, i) => (
        <div key={c.id} className="space-y-2 rounded-lg border bg-background p-3">
          <div className="flex items-center gap-1">
            <Input aria-label={`Criterion ${i + 1}`} value={c.title} maxLength={160} placeholder="Follows policy" onChange={(e) => onChange(replace(criteria, c, { title: e.target.value }))} />
            <Input aria-label={`Points for ${c.title || `criterion ${i + 1}`}`} type="number" min={0} max={100} className="w-20" value={c.points} onChange={(e) => onChange(replace(criteria, c, { points: Math.min(100, Math.max(0, Number(e.target.value) || 0)) }))} />
            <MoveButtons index={i} count={criteria.length} label={c.title || `criterion ${i + 1}`} onMove={(to) => onChange(moved(criteria, i, to))} />
            <RemoveButton label={`Remove ${c.title || `criterion ${i + 1}`}`} onClick={() => onChange(criteria.filter((x) => x !== c))} />
          </div>
          <Textarea aria-label={`What full points look like for ${c.title || `criterion ${i + 1}`}`} rows={1} maxLength={2000} value={c.description} placeholder="What full points look like. Trainees see this too." onChange={(e) => onChange(replace(criteria, c, { description: e.target.value }))} />
        </div>
      ))}
      <AddButton disabled={criteria.length >= 20} onClick={() => onChange([...criteria, { id: newBlockId(), title: "", description: "", points: 10 }])}>
        Add criterion
      </AddButton>
    </div>
  );
}
