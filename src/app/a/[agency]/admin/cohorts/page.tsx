import type { Metadata } from "next";
import { GraduationCapIcon } from "lucide-react";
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
import type { Cohort } from "@/lib/types";
import { createCohort, deleteCohort } from "./actions";
import { CreateCohortForm, DeleteCohortButton } from "./cohort-forms";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Cohorts" };

const fmt = (d: string | null) =>
  d ? new Date(`${d}T00:00:00`).toLocaleDateString("en-US", { dateStyle: "medium" }) : "—";

export default function CohortsPage({ params }: PageProps<"/a/[agency]/admin/cohorts">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CohortsPageContent params={params} />
    </Suspense>
  );
}

async function CohortsPageContent({ params }: Pick<PageProps<"/a/[agency]/admin/cohorts">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();

  const [{ data: cohortData }, { data: memberData }] = await Promise.all([
    supabase
      .from("cohorts")
      .select("id, agency_id, name, starts_on, ends_on")
      .eq("agency_id", agency.id)
      .order("starts_on", { ascending: false, nullsFirst: false }),
    supabase
      .from("memberships")
      .select("cohort_id")
      .eq("agency_id", agency.id)
      .eq("role", "trainee")
      .neq("status", "disabled"),
  ]);
  const cohorts = (cohortData ?? []) as Cohort[];
  const sizes = new Map<string, number>();
  for (const m of memberData ?? []) {
    if (m.cohort_id) sizes.set(m.cohort_id, (sizes.get(m.cohort_id) ?? 0) + 1);
  }

  return (
    <>
      <PageHeader
        title="Cohorts"
        description="Group trainees by academy class or start date. Assign a trainee to a cohort on the People page."
      />
      <div className="space-y-6">
        <CreateCohortForm action={createCohort.bind(null, slug)} />
        {cohorts.length === 0 ? (
          <EmptyState icon={GraduationCapIcon} title="No cohorts yet" />
        ) : (
          <div className="overflow-hidden rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cohort</TableHead>
                  <TableHead>Starts</TableHead>
                  <TableHead>Ends</TableHead>
                  <TableHead>Trainees</TableHead>
                  <TableHead className="w-12">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cohorts.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">{c.name}</TableCell>
                    <TableCell>{fmt(c.starts_on)}</TableCell>
                    <TableCell>{fmt(c.ends_on)}</TableCell>
                    <TableCell>{sizes.get(c.id) ?? 0}</TableCell>
                    <TableCell>
                      <DeleteCohortButton name={c.name} action={deleteCohort.bind(null, slug, c.id)} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </>
  );
}
