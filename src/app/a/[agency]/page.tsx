import { Suspense } from "react";
import { StaffHome } from "@/components/home/staff-home";
import { TraineeHome } from "@/components/home/trainee-home";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { requireMembership } from "@/lib/tenant/guards";
import { isStaffRole } from "@/lib/types";

export default function AgencyHome({ params }: PageProps<"/a/[agency]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<PageProps<"/a/[agency]">, "params">) {
  const { agency: slug } = await params;
  const ctx = await requireMembership(slug);
  const greeting = `Welcome${ctx.user.fullName ? `, ${ctx.user.fullName.split(" ")[0]}` : ""}`;
  return isStaffRole(ctx.membership.role) ? <StaffHome ctx={ctx} greeting={greeting} /> : <TraineeHome ctx={ctx} greeting={greeting} />;
}
