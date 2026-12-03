"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { LayoutListIcon, ScanIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { Box, FormField } from "@/lib/library/types";
import { cn } from "@/lib/utils";

export type FillValue = string | boolean;
export type FillValues = Record<string, FillValue>;
type Page = { url: string; width: number; height: number };
/** How a graded cell is colored. */
export type FieldMark = "correct" | "partial" | "incorrect" | "review";

const MARK_RING: Record<FieldMark, string> = {
  correct: "ring-2 ring-emerald-500",
  partial: "ring-2 ring-amber-500",
  incorrect: "ring-2 ring-red-500",
  review: "ring-2 ring-amber-500 ring-offset-1",
};
const MARK_LABEL: Record<FieldMark, string> = { correct: "right", partial: "partly right", incorrect: "not right", review: "compare it yourself" };

const PHONE = "(max-width: 639px)";
const isPhone = () => window.matchMedia(PHONE).matches;
const watchPhone = (changed: () => void) => {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};

const pct = (b: Box) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
const INPUT_TYPE: Partial<Record<FormField["field_type"], string>> = { number: "number", date: "date" };
// Times are typed, the way officers write them. A browser's own time box shows AM and PM in the US, where
// reports use a 24-hour clock. Grading reads any common way of writing a time.
const PLACEHOLDER: Partial<Record<FormField["field_type"], string>> = { time: "HH:MM", datetime: "YYYY-MM-DD HH:MM" };

/**
 * A form to fill in. "Form" view shows the original pages with inputs placed over each cell;
 * "List" view shows the same fields as a plain, accessible form. Both edit the same values.
 * Used for the admin preview, walkthroughs and practice in lessons, and for tests later.
 */
export function FormFiller({
  pages,
  fields,
  values,
  onChange,
  readOnly = false,
  showRequired = false,
  marks,
  activeKey,
  onSelect,
  className,
}: {
  pages: Page[];
  fields: FormField[];
  values: FillValues;
  onChange: (key: string, value: FillValue) => void;
  readOnly?: boolean;
  showRequired?: boolean;
  /** Colors graded cells. */
  marks?: Record<string, FieldMark>;
  /** The cell being explained. */
  activeKey?: string | null;
  /** Makes the cells of a read-only form clickable, to read about each one. */
  onSelect?: (key: string) => void;
  className?: string;
}) {
  // Cells are too small to fill in on a phone's copy of the page, so start with the list there.
  const onPhone = useSyncExternalStore(watchPhone, isPhone, () => false);
  const [toFillIn] = useState(!readOnly);
  const [chosen, setView] = useState<"form" | "list" | null>(null);
  const view = chosen ?? (onPhone && toFillIn ? "list" : "form");
  const [zoom, setZoom] = useState(100);
  const ordered = useMemo(() => [...fields].sort((a, b) => a.tab_order - b.tab_order), [fields]);

  return (
    <div className={cn("space-y-3", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="View">
          <Button variant={view === "form" ? "secondary" : "ghost"} size="sm" aria-pressed={view === "form"} onClick={() => setView("form")}>
            <ScanIcon aria-hidden />
            Form
          </Button>
          <Button variant={view === "list" ? "secondary" : "ghost"} size="sm" aria-pressed={view === "list"} onClick={() => setView("list")}>
            <LayoutListIcon aria-hidden />
            List
          </Button>
        </div>
        {view === "form" && (
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(50, z - 25))} disabled={zoom <= 50}>
              <ZoomOutIcon />
            </Button>
            <span className="w-10 text-center text-xs tabular-nums">{zoom}%</span>
            <Button variant="ghost" size="icon-sm" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(250, z + 25))} disabled={zoom >= 250}>
              <ZoomInIcon />
            </Button>
          </div>
        )}
      </div>

      {view === "form" ? (
        <div className="overflow-x-auto rounded-lg bg-muted/50 p-3">
          <div className="mx-auto space-y-4" style={{ width: `${zoom}%` }}>
            {pages.map((page, i) => (
              <figure
                key={i}
                className="relative bg-white shadow-sm ring-1 ring-black/10"
                style={{ containerType: "inline-size" }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
                <img src={page.url} width={page.width} height={page.height} alt={`Page ${i + 1}`} className="block h-auto w-full" draggable={false} />
                <div className="absolute inset-0">
                  {ordered
                    .filter((f) => f.page === i + 1)
                    .map((f) => (
                      <OverlayInput
                        key={f.key}
                        field={f}
                        aspect={page.height / page.width}
                        value={values[f.key]}
                        onChange={(v) => onChange(f.key, v)}
                        readOnly={readOnly}
                        showRequired={showRequired}
                      />
                    ))}
                  {ordered
                    .filter((f) => f.page === i + 1 && (marks?.[f.key] || activeKey === f.key || onSelect))
                    .map((f) => (
                      <CellOutline key={f.key} field={f} mark={marks?.[f.key]} active={activeKey === f.key} onSelect={onSelect} />
                    ))}
                </div>
              </figure>
            ))}
          </div>
        </div>
      ) : (
        <ListView fields={ordered} pageCount={pages.length} values={values} onChange={onChange} readOnly={readOnly} showRequired={showRequired} marks={marks} activeKey={activeKey} />
      )}
    </div>
  );
}

/** Drawn over a cell to show its result, that it's being explained, or that it can be chosen. */
function CellOutline({ field, mark, active, onSelect }: { field: FormField; mark?: FieldMark; active: boolean; onSelect?: (key: string) => void }) {
  const boxes = field.field_type === "radio" ? field.options.flatMap((o) => (o.box ? [o.box] : [])) : [field];
  const look = cn("absolute rounded-[2px]", mark && MARK_RING[mark], active && "bg-amber-200/40 ring-3 ring-amber-500");
  return boxes.map((box, i) =>
    onSelect ? (
      <button
        key={i}
        type="button"
        aria-label={`${field.label}${mark ? `, ${MARK_LABEL[mark]}` : ""}`}
        aria-pressed={active}
        tabIndex={i === 0 ? 0 : -1}
        onClick={() => onSelect(field.key)}
        className={cn(look, "cursor-pointer outline-none hover:bg-sky-200/40 focus-visible:ring-3 focus-visible:ring-sky-500")}
        style={pct(box)}
      />
    ) : (
      <span key={i} aria-hidden className={cn(look, "pointer-events-none")} style={pct(box)} />
    ),
  );
}

/** Text sized to the cell: a share of the cell height, in container units so it follows zoom. A tall cell is for more lines, not bigger ones. */
function fontSize(field: FormField, aspect: number) {
  const height = field.h * aspect * 100;
  const fitted = field.field_type === "multiline" ? Math.min(height * 0.32, 1.5) : height * 0.62;
  const cq = field.font_size ? field.font_size / 8.5 : fitted; // 8.5in page: pt -> cqw
  return `clamp(7px, ${cq.toFixed(3)}cqw, 28px)`;
}

function OverlayInput({
  field,
  aspect,
  value,
  onChange,
  readOnly,
  showRequired,
}: {
  field: FormField;
  aspect: number;
  value: FillValue | undefined;
  onChange: (v: FillValue) => void;
  readOnly: boolean;
  showRequired: boolean;
}) {
  const missing = showRequired && field.required && (value === undefined || value === "" || value === false);
  const cell = cn(
    "absolute rounded-[2px] bg-sky-100/50 text-black outline-none transition-colors hover:bg-sky-100/80 focus:bg-sky-50 focus:ring-2 focus:ring-sky-500",
    missing && "ring-2 ring-red-400",
    readOnly && "pointer-events-none bg-transparent",
  );
  const common = {
    "aria-label": field.label,
    title: field.guidance ? `${field.label}: ${field.guidance}` : field.label,
    disabled: readOnly,
    "aria-required": field.required || undefined,
  };

  if (field.field_type === "checkbox") {
    const checked = value === true;
    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        {...common}
        onClick={() => onChange(!checked)}
        className={cn(cell, "grid place-items-center font-bold leading-none")}
        style={{ ...pct(field), fontSize: fontSize(field, aspect) }}
      >
        {checked ? "✕" : ""}
      </button>
    );
  }

  if (field.field_type === "radio") {
    return (
      <div role="radiogroup" aria-label={field.label} className="contents">
        {field.options.map((o) =>
          o.box ? (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={value === o.value}
              aria-label={`${field.label}: ${o.label || o.value}`}
              disabled={readOnly}
              onClick={() => onChange(o.value)}
              className={cn(cell, "grid place-items-center rounded-full font-bold leading-none")}
              style={{ ...pct(o.box), fontSize: fontSize({ ...field, h: o.box.h }, aspect) }}
            >
              {value === o.value ? "●" : ""}
            </button>
          ) : null,
        )}
      </div>
    );
  }

  if (field.field_type === "select") {
    return (
      <select
        {...common}
        value={typeof value === "string" ? value : ""}
        onChange={(e) => onChange(e.target.value)}
        className={cn(cell, "appearance-none px-[0.3em]")}
        style={{ ...pct(field), fontSize: fontSize(field, aspect) }}
      >
        <option value="" />
        {field.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label || o.value}
          </option>
        ))}
      </select>
    );
  }

  if (field.field_type === "multiline") {
    return (
      <textarea
        {...common}
        value={typeof value === "string" ? value : ""}
        maxLength={field.max_length ?? undefined}
        onChange={(e) => onChange(e.target.value)}
        className={cn(cell, "resize-none px-[0.3em] py-[0.15em] leading-snug")}
        style={{ ...pct(field), fontSize: fontSize(field, aspect) }}
      />
    );
  }

  return (
    <input
      {...common}
      type={INPUT_TYPE[field.field_type] ?? "text"}
      placeholder={readOnly ? undefined : PLACEHOLDER[field.field_type]}
      value={typeof value === "string" ? value : ""}
      maxLength={field.max_length ?? undefined}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        cell,
        "px-[0.3em]",
        (field.field_type === "signature" || field.field_type === "initials") && "font-serif italic",
      )}
      style={{ ...pct(field), fontSize: fontSize(field, aspect) }}
    />
  );
}

function ListView({
  fields,
  pageCount,
  values,
  onChange,
  readOnly,
  showRequired,
  marks,
  activeKey,
}: {
  fields: FormField[];
  pageCount: number;
  values: FillValues;
  onChange: (key: string, value: FillValue) => void;
  readOnly: boolean;
  showRequired: boolean;
  marks?: Record<string, FieldMark>;
  activeKey?: string | null;
}) {
  const pages = Array.from({ length: pageCount }, (_, i) => fields.filter((f) => f.page === i + 1)).filter((p) => p.length);
  return (
    <div className="space-y-6 rounded-xl border bg-card p-4">
      {pages.map((pageFields) => (
        <fieldset key={pageFields[0].page} className="space-y-4">
          {pageCount > 1 && <legend className="mb-2 text-sm font-semibold text-muted-foreground">Page {pageFields[0].page}</legend>}
          {pageFields.map((f) => {
            const id = `list-${f.key}`;
            const v = values[f.key];
            const missing = showRequired && f.required && (v === undefined || v === "" || v === false);
            const label = (
              <>
                {f.label}
                {f.required && showRequired && <span className="text-destructive"> *</span>}
              </>
            );
            return (
              <div key={f.key} className={cn("space-y-1.5 rounded-md", marks?.[f.key] && cn("p-2", MARK_RING[marks[f.key]]), activeKey === f.key && "bg-amber-50 p-2 dark:bg-amber-950")}>
                {f.field_type === "checkbox" ? (
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={v === true}
                      disabled={readOnly}
                      onChange={(e) => onChange(f.key, e.target.checked)}
                      className="size-4 accent-primary"
                    />
                    {label}
                  </label>
                ) : f.field_type === "radio" ? (
                  <fieldset>
                    <legend className="text-sm font-medium">{label}</legend>
                    <div className="mt-1 flex flex-wrap gap-4">
                      {f.options.map((o) => (
                        <label key={o.value} className="flex items-center gap-1.5 text-sm">
                          <input
                            type="radio"
                            name={id}
                            value={o.value}
                            checked={v === o.value}
                            disabled={readOnly}
                            onChange={() => onChange(f.key, o.value)}
                            className="accent-primary"
                          />
                          {o.label || o.value}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ) : (
                  <>
                    <Label htmlFor={id}>{label}</Label>
                    {f.field_type === "select" ? (
                      <NativeSelect id={id} value={typeof v === "string" ? v : ""} disabled={readOnly} onChange={(e) => onChange(f.key, e.target.value)}>
                        <option value="">Choose…</option>
                        {f.options.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label || o.value}
                          </option>
                        ))}
                      </NativeSelect>
                    ) : f.field_type === "multiline" ? (
                      <Textarea
                        id={id}
                        rows={4}
                        value={typeof v === "string" ? v : ""}
                        maxLength={f.max_length ?? undefined}
                        disabled={readOnly}
                        onChange={(e) => onChange(f.key, e.target.value)}
                      />
                    ) : (
                      <Input
                        id={id}
                        type={INPUT_TYPE[f.field_type] ?? "text"}
                        placeholder={readOnly ? undefined : PLACEHOLDER[f.field_type]}
                        value={typeof v === "string" ? v : ""}
                        maxLength={f.max_length ?? undefined}
                        disabled={readOnly}
                        aria-invalid={missing || undefined}
                        onChange={(e) => onChange(f.key, e.target.value)}
                      />
                    )}
                  </>
                )}
                {f.guidance && <p className="text-xs text-muted-foreground">{f.guidance}</p>}
              </div>
            );
          })}
        </fieldset>
      ))}
    </div>
  );
}
