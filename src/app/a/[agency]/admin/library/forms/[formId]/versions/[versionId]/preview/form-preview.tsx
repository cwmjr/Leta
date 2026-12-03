"use client";

import { useState } from "react";
import { RotateCcwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormFiller, type FillValues } from "@/components/form-filler/form-filler";
import type { FormField } from "@/lib/library/types";

export function FormPreview({ pages, fields }: { pages: { url: string; width: number; height: number }[]; fields: FormField[] }) {
  const [values, setValues] = useState<FillValues>({});
  const [showRequired, setShowRequired] = useState(false);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card px-3 py-2 text-sm">
        <span className="text-muted-foreground">This is what trainees see. Nothing you type here is saved.</span>
        <label className="ml-auto flex items-center gap-2">
          <input type="checkbox" className="size-4 accent-primary" checked={showRequired} onChange={(e) => setShowRequired(e.target.checked)} />
          Highlight empty required fields
        </label>
        <Button variant="ghost" size="sm" onClick={() => setValues({})}>
          <RotateCcwIcon aria-hidden />
          Clear
        </Button>
      </div>
      <FormFiller
        pages={pages}
        fields={fields}
        values={values}
        showRequired={showRequired}
        onChange={(key, value) => setValues((v) => ({ ...v, [key]: value }))}
      />
    </div>
  );
}
