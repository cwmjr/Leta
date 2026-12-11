import type { Metadata } from "next";
import Link from "next/link";
import { Building2Icon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Stats } from "@/components/insights/figures";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { formatUsd } from "@/lib/ai/models";
import { getMonthSpend } from "@/lib/ai/usage";
import { budgetState, count } from "@/lib/insights/mastery";
import { formatBytes } from "@/lib/library/storage";
import { createClient } from "@/lib/supabase/server";
import { listMyGrants } from "@/lib/support/store";
import { createAgency } from "./actions";
import { CreateAgencyDialog } from "./create-agency-dialog";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Agencies" };

type OverviewRow = {
  id: string;
  name: string;
  slug: string;
  state: string | null;
  status: "active" | "suspended";
  is_demo: boolean;
  ai_monthly_budget_usd: number;
  admins: number;
  ftos: number;
  trainees: number;
  ai_spend_this_month: number;
  ai_spend_last_month: number;
  active_people: number;
  storage_bytes: number;
};

const sum = (rows: OverviewRow[], of: (r: OverviewRow) => number) => rows.reduce((n, r) => n + Number(of(r)), 0);

export default function PlatformHome() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PlatformHomeContent />
    </Suspense>
  );
}

async function PlatformHomeContent() {
  const user = await requirePlatformAdmin();
  const supabase = await createClient();
  const [{ data }, shared, grants, { count: newRequests }] = await Promise.all([
    supabase.rpc("platform_agency_overview"),
    getMonthSpend(null),
    listMyGrants(user.id),
    supabase.from("demo_requests").select("id", { count: "exact", head: true }).eq("status", "new").eq("likely_bot", false),
  ]);
  const rows = (data ?? []) as OverviewRow[];
  const customers = rows.filter((r) => !r.is_demo);
  const letIn = new Set(grants.map((g) => g.agency_id));
  const tight = rows.filter((r) => r.status === "active" && budgetState(Number(r.ai_spend_this_month), Number(r.ai_monthly_budget_usd)) !== "ok");
  const hasDemo = rows.some((r) => r.is_demo);

  return (
    <>
      <PageHeader
        title="Agencies"
        description="Each agency's training data is private to it. You see counts and spend only."
        actions={<CreateAgencyDialog action={createAgency} demoExists={hasDemo} />}
      />
      {(newRequests ?? 0) > 0 && (
        <Link href="/platform/requests" className="mb-6 flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm hover:bg-primary/10">
          <span className="flex-1 font-medium">
            {newRequests === 1 ? "1 agency has" : `${newRequests} agencies have`} asked for a demo
          </span>
          <span className="underline underline-offset-4">See requests</span>
        </Link>
      )}
      {rows.length === 0 ? (
        <EmptyState icon={Building2Icon} title="No Agencies Yet">
          Create the first agency and invite its admin. You can also create the demo agency used for
          public share links.
        </EmptyState>
      ) : (
        <div className="space-y-6">
        <Stats
          items={[
            { label: "Agencies", value: String(customers.length), note: customers.some((r) => r.status !== "active") ? `${customers.filter((r) => r.status !== "active").length} suspended` : hasDemo ? "and the demo agency" : undefined },
            { label: "Active People", value: sum(rows, (r) => r.active_people).toLocaleString("en-US"), note: `of ${sum(rows, (r) => r.admins + r.ftos + r.trainees).toLocaleString("en-US")}, in the past 30 days` },
            { label: "AI This Month", value: formatUsd(sum(rows, (r) => r.ai_spend_this_month) + shared), note: `${formatUsd(sum(rows, (r) => r.ai_spend_last_month))} last month${shared ? ` · includes ${formatUsd(shared)} for the shared library` : ""}` },
            { label: "Files", value: formatBytes(sum(rows, (r) => r.storage_bytes)), note: "Documents, forms and footage" },
          ]}
        />
        {tight.length > 0 && (
          <p className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
            {count(tight.length, "agency has", "agencies have")} used most of this month&apos;s AI budget: {tight.map((r) => r.name).join(", ")}. Raise it on the agency&apos;s page if they need more.
          </p>
        )}
        <div className="overflow-hidden rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Agency</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="text-right">Admins</TableHead>
                <TableHead className="text-right">FTOs</TableHead>
                <TableHead className="text-right">Trainees</TableHead>
                <TableHead className="text-right">Active</TableHead>
                <TableHead className="text-right">Files</TableHead>
                <TableHead className="text-right">AI this month</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link href={`/platform/agencies/${r.id}`} className="font-medium hover:underline">
                      {r.name}
                    </Link>
                    <div className="text-xs text-muted-foreground">/a/{r.slug}</div>
                  </TableCell>
                  <TableCell>{r.state ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.admins}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.ftos}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.trainees}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.active_people}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatBytes(Number(r.storage_bytes))}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatUsd(Number(r.ai_spend_this_month))}
                    <span className="text-muted-foreground"> / {formatUsd(Number(r.ai_monthly_budget_usd))}</span>
                  </TableCell>
                  <TableCell className="space-x-1">
                    {r.is_demo && <Badge variant="secondary">Demo</Badge>}
                    {letIn.has(r.id) && <Badge variant="secondary">Let you in</Badge>}
                    <Badge variant={r.status === "active" ? "outline" : "destructive"}>
                      {r.status === "active" ? "Active" : "Suspended"}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        </div>
      )}
    </>
  );
}
