import type { Metadata } from "next";
import { Suspense } from "react";
import { InboxIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { DEMO_SOURCE_LABELS, OFFICER_RANGES, type DemoRequest } from "@/lib/demo-request-types";
import { createClient } from "@/lib/supabase/server";
import { setDemoRequestStatus } from "./actions";
import { StatusSelect } from "./status-select";

export const metadata: Metadata = { title: "Demo Requests" };

const MAX_SHOWN = 500;

export default function DemoRequestsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  await requirePlatformAdmin();
  const supabase = await createClient();
  const { data } = await supabase.from("demo_requests").select("*").order("created_at", { ascending: false }).limit(MAX_SHOWN);
  const all = (data ?? []) as DemoRequest[];
  const people = all.filter((r) => !r.likely_bot);
  const bots = all.filter((r) => r.likely_bot);
  const open = people.filter((r) => r.status === "new").length;

  return (
    <>
      <PageHeader
        title="Demo Requests"
        description={people.length ? `${open} new · ${people.length} in all. Every new one is emailed to platform admins.` : "Agencies that ask for a demo from the homepage or a public demo link."}
      />
      {people.length === 0 && bots.length === 0 ? (
        <EmptyState icon={InboxIcon} title="No Requests Yet">
          The homepage and every public demo link have a Request a demo button. Requests arrive here and by email.
        </EmptyState>
      ) : (
        <div className="space-y-8">
          <RequestList rows={people} />
          {bots.length > 0 && (
            <details>
              <summary className="cursor-pointer text-sm font-medium">Probably From Bots ({bots.length})</summary>
              <p className="mt-2 text-sm text-muted-foreground">Vercel BotID took these for bots, so nobody was emailed. They&apos;re kept in case one is real.</p>
              <div className="mt-3">
                <RequestList rows={bots} />
              </div>
            </details>
          )}
        </div>
      )}
    </>
  );
}

function RequestList({ rows }: { rows: DemoRequest[] }) {
  if (!rows.length) return <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">None yet.</p>;
  return (
    <ul className="divide-y rounded-xl border">
      {rows.map((r) => (
        <li key={r.id} className="grid gap-3 px-4 py-4 sm:grid-cols-[1fr_auto]">
          <div className="min-w-0 space-y-1">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{r.agency}</span>
              {r.state && <span className="text-sm text-muted-foreground">{r.state}</span>}
              {r.officers && <Badge variant="outline">{OFFICER_RANGES[r.officers]} officers</Badge>}
              {r.status === "new" && <Badge>New</Badge>}
            </p>
            <p className="text-sm">
              {r.name}
              {r.title && <span className="text-muted-foreground">, {r.title}</span>} ·{" "}
              <a href={`mailto:${r.email}`} className="underline underline-offset-4">
                {r.email}
              </a>
              {r.phone && (
                <>
                  {" · "}
                  <a href={`tel:${r.phone}`} className="underline underline-offset-4">
                    {r.phone}
                  </a>
                </>
              )}
            </p>
            {r.message && <p className="text-sm whitespace-pre-line text-muted-foreground">&ldquo;{r.message}&rdquo;</p>}
            <p className="text-xs text-muted-foreground">
              <LocalDate value={r.created_at} time /> · {DEMO_SOURCE_LABELS[r.source]}
              {r.source_title && `: ${r.source_title}`}
            </p>
          </div>
          <div className="sm:pt-0.5">
            <StatusSelect label={`How the request from ${r.agency} is going`} value={r.status} save={setDemoRequestStatus.bind(null, r.id)} />
          </div>
        </li>
      ))}
    </ul>
  );
}
