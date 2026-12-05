import { Suspense } from "react";
import type { Metadata } from "next";
import { UsersIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import type { Cohort, MemberRole, MemberStatus } from "@/lib/types";
import { createCohort, deleteCohort } from "../cohorts/actions";
import { inviteMember, pairTrainees, resendMemberInvite, setCohort, setMemberStatus, setTraineeFtos, updateMember } from "./actions";
import { CohortsDialog } from "./cohorts-dialog";
import { InviteMemberDialog } from "./invite-member-dialog";
import { PeopleTable, type Pair, type PersonRow } from "./people-table";

export const metadata: Metadata = { title: "People" };

type Row = {
  id: string;
  user_id: string;
  role: MemberRole;
  status: MemberStatus;
  badge_number: string | null;
  cohort_id: string | null;
  profile: { full_name: string; email: string } | null;
};

const ROLE_ORDER: Record<MemberRole, number> = { trainee: 0, fto: 1, admin: 2 };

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

  const [{ data: members }, { data: cohorts }, { data: pairs }] = await Promise.all([
    supabase.from("memberships").select("id, user_id, role, status, badge_number, cohort_id, profile:profiles(full_name, email)").eq("agency_id", agency.id).order("invited_at"),
    supabase.from("cohorts").select("id, agency_id, name, starts_on, ends_on").eq("agency_id", agency.id).order("name"),
    supabase.from("fto_trainees").select("fto_user_id, trainee_user_id").eq("agency_id", agency.id),
  ]);
  const rows: PersonRow[] = ((members ?? []) as unknown as Row[])
    .map((r) => ({
      id: r.id,
      userId: r.user_id,
      name: r.profile?.full_name || r.profile?.email || "Someone without a name",
      email: r.profile?.email ?? "",
      role: r.role,
      status: r.status,
      badgeNumber: r.badge_number,
      cohortId: r.cohort_id,
    }))
    // Trainees first, since they're who most changes are about; then by name.
    .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.name.localeCompare(b.name));
  const cohortList = (cohorts ?? []) as Cohort[];
  const pairList: Pair[] = (pairs ?? []).map((p) => ({ ftoUserId: p.fto_user_id as string, traineeUserId: p.trainee_user_id as string }));
  const counts = rows.reduce((acc, r) => (r.status === "disabled" ? acc : { ...acc, [r.role]: acc[r.role] + 1 }), { admin: 0, fto: 0, trainee: 0 } as Record<MemberRole, number>);
  const inCohort = rows.reduce<Record<string, number>>((acc, r) => (r.cohortId && r.status !== "disabled" ? { ...acc, [r.cohortId]: (acc[r.cohortId] ?? 0) + 1 } : acc), {});
  const ftos = rows.filter((r) => r.role === "fto" && r.status !== "disabled").map((r) => ({ userId: r.userId, name: r.name }));

  return (
    <>
      <PageHeader
        title="People"
        description={`${counts.trainee} trainee${counts.trainee === 1 ? "" : "s"} · ${counts.fto} FTO${counts.fto === 1 ? "" : "s"} · ${counts.admin} admin${counts.admin === 1 ? "" : "s"}`}
        actions={
          <>
            <CohortsDialog cohorts={cohortList} counts={inCohort} create={createCohort.bind(null, slug)} remove={deleteCohort.bind(null, slug)} />
            <InviteMemberDialog action={inviteMember.bind(null, slug)} cohorts={cohortList} ftos={ftos} />
          </>
        }
      />
      {rows.length === 0 ? (
        <EmptyState icon={UsersIcon} title="No one here yet">
          Invite your FTOs and trainees. They&apos;ll get an email to set a password.
        </EmptyState>
      ) : (
        <PeopleTable
          rows={rows}
          pairs={pairList}
          cohorts={cohortList}
          selfUserId={user.id}
          updateMember={updateMember.bind(null, slug)}
          setStatus={setMemberStatus.bind(null, slug)}
          resend={resendMemberInvite.bind(null, slug)}
          pairTrainees={pairTrainees.bind(null, slug)}
          setTraineeFtos={setTraineeFtos.bind(null, slug)}
          setCohort={setCohort.bind(null, slug)}
        />
      )}
    </>
  );
}
