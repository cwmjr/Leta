import type { Metadata } from "next";
import { UsersIcon } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Trainees" };

type Row = {
  user_id: string;
  badge_number: string | null;
  cohort: { name: string } | null;
  profile: { full_name: string; email: string } | null;
};

export default function TraineesPage({ params }: PageProps<"/a/[agency]/trainees">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TraineesPageContent params={params} />
    </Suspense>
  );
}

async function TraineesPageContent({ params }: Pick<PageProps<"/a/[agency]/trainees">, "params">) {
  const { agency: slug } = await params;
  const { agency, membership, user } = await requireMembership(slug, ["admin", "fto"]);
  const supabase = await createClient();

  // Admins see every trainee; FTOs see the trainees paired with them.
  let traineeIds: string[] | null = null;
  if (membership.role === "fto") {
    const { data } = await supabase
      .from("fto_trainees")
      .select("trainee_user_id")
      .eq("agency_id", agency.id)
      .eq("fto_user_id", user.id);
    traineeIds = (data ?? []).map((r) => r.trainee_user_id);
  }

  let query = supabase
    .from("memberships")
    .select("user_id, badge_number, cohort:cohorts(name), profile:profiles(full_name, email)")
    .eq("agency_id", agency.id)
    .eq("role", "trainee")
    .neq("status", "disabled");
  if (traineeIds) query = query.in("user_id", traineeIds.length ? traineeIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data } = await query;
  const rows = ((data ?? []) as unknown as Row[]).sort((a, b) =>
    (a.profile?.full_name ?? "").localeCompare(b.profile?.full_name ?? ""),
  );

  return (
    <>
      <PageHeader
        title={membership.role === "fto" ? "My trainees" : "Trainees"}
        description={
          membership.role === "fto"
            ? "Trainees an agency admin has paired with you."
            : "Everyone in the agency with the trainee role."
        }
      />
      {rows.length === 0 ? (
        <EmptyState icon={UsersIcon} title="No trainees yet">
          {membership.role === "fto"
            ? "An agency admin pairs trainees with you on the FTO pairings page."
            : "Invite trainees on the People page."}
        </EmptyState>
      ) : (
        <div className="overflow-hidden rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Cohort</TableHead>
                <TableHead>Badge / cadet #</TableHead>
                <TableHead className="hidden md:table-cell">Progress</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.user_id}>
                  <TableCell>
                    <div className="font-medium">{r.profile?.full_name || "—"}</div>
                    <div className="text-xs text-muted-foreground">{r.profile?.email}</div>
                  </TableCell>
                  <TableCell>{r.cohort?.name ?? "—"}</TableCell>
                  <TableCell>{r.badge_number ?? "—"}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    No training assigned yet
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
