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
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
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
};

const usd = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n));

export default function PlatformHome() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PlatformHomeContent />
    </Suspense>
  );
}

async function PlatformHomeContent() {
  await requirePlatformAdmin();
  const supabase = await createClient();
  const { data } = await supabase.rpc("platform_agency_overview");
  const rows = (data ?? []) as OverviewRow[];
  const hasDemo = rows.some((r) => r.is_demo);

  return (
    <>
      <PageHeader
        title="Agencies"
        description="Each agency's training data is private to it. You see counts and spend only."
        actions={<CreateAgencyDialog action={createAgency} demoExists={hasDemo} />}
      />
      {rows.length === 0 ? (
        <EmptyState icon={Building2Icon} title="No agencies yet">
          Create the first agency and invite its admin. You can also create the demo agency used for
          public share links.
        </EmptyState>
      ) : (
        <div className="overflow-hidden rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Agency</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="text-right">Admins</TableHead>
                <TableHead className="text-right">FTOs</TableHead>
                <TableHead className="text-right">Trainees</TableHead>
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
                  <TableCell className="text-right tabular-nums">
                    {usd(r.ai_spend_this_month)}
                    <span className="text-muted-foreground"> / {usd(r.ai_monthly_budget_usd)}</span>
                  </TableCell>
                  <TableCell className="space-x-1">
                    {r.is_demo && <Badge variant="secondary">Demo</Badge>}
                    <Badge variant={r.status === "active" ? "outline" : "destructive"}>
                      {r.status === "active" ? "Active" : "Suspended"}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
