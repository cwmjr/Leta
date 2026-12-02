import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import type { Metadata } from "next";
import { UsersIcon } from "lucide-react";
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
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { ROLE_LABELS, type Cohort, type MemberRole, type MemberStatus } from "@/lib/types";
import { inviteMember, resendMemberInvite, setMemberStatus, updateMember } from "./actions";
import { InviteMemberDialog } from "./invite-member-dialog";
import { MemberActions } from "./member-actions";

export const metadata: Metadata = { title: "People" };

type Row = {
  id: string;
  user_id: string;
  role: MemberRole;
  status: MemberStatus;
  badge_number: string | null;
  cohort_id: string | null;
  invited_at: string;
  profile: { full_name: string; email: string } | null;
};

const STATUS_STYLES: Record<MemberStatus, { label: string; variant: "secondary" | "outline" | "destructive" }> = {
  active: { label: "Active", variant: "secondary" },
  invited: { label: "Invited", variant: "outline" },
  disabled: { label: "No access", variant: "destructive" },
};

export default function PeoplePage({ params }: PageProps<"/a/[agency]/admin/people">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PeoplePageContent params={params} />
    </Suspense>
  );
}

async function PeoplePageContent({ params }: Pick<PageProps<"/a/[agency]/admin/people">, "params">) {
  const { agency: slug } = await params;
  const { agency, user } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();

  const [{ data: members }, { data: cohorts }] = await Promise.all([
    supabase
      .from("memberships")
      .select(
        "id, user_id, role, status, badge_number, cohort_id, invited_at, profile:profiles(full_name, email)",
      )
      .eq("agency_id", agency.id)
      .order("role")
      .order("invited_at"),
    supabase.from("cohorts").select("id, agency_id, name, starts_on, ends_on").eq("agency_id", agency.id).order("name"),
  ]);
  const rows = (members ?? []) as unknown as Row[];
  const cohortList = (cohorts ?? []) as Cohort[];
  const cohortName = new Map(cohortList.map((c) => [c.id, c.name]));

  const counts = rows.reduce(
    (acc, r) => (r.status === "disabled" ? acc : { ...acc, [r.role]: acc[r.role] + 1 }),
    { admin: 0, fto: 0, trainee: 0 } as Record<MemberRole, number>,
  );

  return (
    <>
      <PageHeader
        title="People"
        description={`${counts.admin} admin${counts.admin === 1 ? "" : "s"} · ${counts.fto} FTO${counts.fto === 1 ? "" : "s"} · ${counts.trainee} trainee${counts.trainee === 1 ? "" : "s"}`}
        actions={<InviteMemberDialog action={inviteMember.bind(null, slug)} cohorts={cohortList} />}
      />

      {rows.length === 0 ? (
        <EmptyState icon={UsersIcon} title="No one here yet">
          Invite your FTOs and trainees. They&apos;ll get an email to set a password.
        </EmptyState>
      ) : (
        <div className="overflow-hidden rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead className="hidden sm:table-cell">Cohort</TableHead>
                <TableHead className="hidden md:table-cell">Badge / cadet #</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-12">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id} className={row.status === "disabled" ? "opacity-60" : undefined}>
                  <TableCell>
                    <div className="font-medium">{row.profile?.full_name || "—"}</div>
                    <div className="text-xs text-muted-foreground">{row.profile?.email}</div>
                  </TableCell>
                  <TableCell>{ROLE_LABELS[row.role]}</TableCell>
                  <TableCell className="hidden sm:table-cell">
                    {row.cohort_id ? cohortName.get(row.cohort_id) : "—"}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{row.badge_number || "—"}</TableCell>
                  <TableCell>
                    <Badge variant={STATUS_STYLES[row.status].variant}>{STATUS_STYLES[row.status].label}</Badge>
                  </TableCell>
                  <TableCell>
                    <MemberActions
                      member={{
                        id: row.id,
                        name: row.profile?.full_name || row.profile?.email || "this member",
                        role: row.role,
                        status: row.status,
                        cohortId: row.cohort_id,
                        badgeNumber: row.badge_number,
                        isSelf: row.user_id === user.id,
                      }}
                      cohorts={cohortList}
                      updateAction={updateMember.bind(null, slug)}
                      disableAction={setMemberStatus.bind(null, slug, row.id, "disabled")}
                      enableAction={setMemberStatus.bind(null, slug, row.id, "active")}
                      resendAction={resendMemberInvite.bind(null, slug, row.id)}
                    />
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
