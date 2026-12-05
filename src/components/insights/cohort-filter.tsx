"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";

/** Narrows everything on the page down to a cohort. It's in the address, so it can be shared. */
export function CohortFilter({ cohorts, current }: { cohorts: { id: string; name: string }[]; current: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  if (!cohorts.length) return null;
  return (
    <div className="flex items-center gap-2" aria-busy={pending}>
      <Label htmlFor="cohort" className="text-muted-foreground">
        Cohort
      </Label>
      <div className="w-48">
        <NativeSelect id="cohort" value={current ?? ""} disabled={pending} onChange={(e) => startTransition(() => router.push(e.target.value ? `${pathname}?cohort=${e.target.value}` : pathname))}>
          <option value="">Everyone</option>
          {cohorts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
      </div>
    </div>
  );
}
