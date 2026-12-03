"use client";

/** A set of checkboxes shown as chips, for choosing a few things from a short list. */
export function ChipPicker({ legend, options, value, onChange }: { legend: string; options: { id: string; label: string }[]; value: string[]; onChange: (ids: string[]) => void }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto p-1">
        {options.map((o) => {
          const on = value.includes(o.id);
          return (
            <label
              key={o.id}
              className={`relative flex cursor-pointer items-center rounded-full border px-2.5 py-1 text-xs transition-colors has-focus-visible:ring-3 has-focus-visible:ring-ring/50 ${on ? "border-primary bg-primary/10" : "text-muted-foreground hover:bg-muted"}`}
            >
              <input type="checkbox" className="sr-only" checked={on} onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((v) => v !== o.id))} />
              {o.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
