"use client";

import { useState, useTransition } from "react";
import { Loader2Icon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/lib/types";

/** One button per report type that isn't set up yet; each sets it up with AI, from the manual. */
export function ReportTypeButtons({ templates, build }: { templates: { id: string; name: string }[]; build: (templateId: string) => Promise<ActionState> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  return (
    <div className="flex flex-wrap gap-2">
      {templates.map((t) => (
        <Button
          key={t.id}
          type="button"
          variant="outline"
          disabled={busy !== null}
          onClick={() => {
            setBusy(t.id);
            startTransition(async () => {
              const result = await build(t.id).catch((): ActionState => ({ ok: false, message: "The connection was lost. Reload the page to see whether it was set up." }));
              if (result.ok) toast.success(result.message ?? "Set up.");
              else toast.error(result.message ?? "That didn't work.");
              setBusy(null);
            });
          }}
        >
          {busy === t.id ? <Loader2Icon className="animate-spin" aria-hidden /> : <PlusIcon aria-hidden />}
          {busy === t.id ? `Setting up the ${t.name.toLowerCase()}…` : t.name}
        </Button>
      ))}
    </div>
  );
}
