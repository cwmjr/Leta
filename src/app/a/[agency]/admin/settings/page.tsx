import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { getSupportOverview, listSupportContacts } from "@/lib/support/store";
import { requireMembership } from "@/lib/tenant/guards";
import { updateAgencySettings } from "./actions";
import { SettingsForm } from "./settings-form";
import { SupportAccess } from "./support-access";
import { endSupportAccess, grantSupportAccess } from "./support-actions";

export const metadata: Metadata = { title: "Agency settings" };

export default function SettingsPage({ params }: PageProps<"/a/[agency]/admin/settings">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SettingsPageContent params={params} />
    </Suspense>
  );
}

async function SettingsPageContent({ params }: Pick<PageProps<"/a/[agency]/admin/settings">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const [overview, contacts] = await Promise.all([getSupportOverview(agency.id), listSupportContacts()]);
  return (
    <>
      <PageHeader title="Settings" description="Your agency's profile, who can do what, and letting support look." />
      <div className="space-y-10">
        <SettingsForm agency={agency} action={updateAgencySettings.bind(null, slug)} />
        <SupportAccess overview={overview} contacts={contacts} grant={grantSupportAccess.bind(null, slug)} end={endSupportAccess.bind(null, slug)} />
      </div>
    </>
  );
}
