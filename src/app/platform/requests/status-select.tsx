"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { NativeSelect } from "@/components/ui/native-select";
import { DEMO_STATUS_LABELS, type DemoStatus } from "@/lib/demo-request-types";
import type { ActionState } from "@/lib/types";

export function StatusSelect({ label, value, save }: { label: string; value: DemoStatus; save: (status: DemoStatus) => Promise<ActionState> }) {
  const [pending, startTransition] = useTransition();
  return (
    <NativeSelect
      aria-label={label}
      className="h-8 w-32"
      value={value}
      disabled={pending}
      onChange={(e) =>
        startTransition(async () => {
          const result = await save(e.target.value as DemoStatus);
          if (!result.ok) toast.error(result.message ?? "That didn't work.");
        })
      }
    >
      {Object.entries(DEMO_STATUS_LABELS).map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </NativeSelect>
  );
}
