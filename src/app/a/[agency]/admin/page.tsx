import { redirect } from "next/navigation";
import { requireMembership } from "@/lib/tenant/guards";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export default function AdminIndex({ params }: PageProps<"/a/[agency]/admin">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminIndexContent params={params} />
    </Suspense>
  );
}

async function AdminIndexContent({ params }: Pick<PageProps<"/a/[agency]/admin">, "params">) {
  const { agency } = await params;
  await requireMembership(agency, ["admin"]);
  redirect(`/a/${agency}/admin/people`);
  return null;
}
