import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { updateAgencySettings } from "./actions";
import { SettingsForm } from "./settings-form";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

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
  return (
    <>
      <PageHeader title="Settings" description="Your agency's profile and who can do what." />
      <SettingsForm agency={agency} action={updateAgencySettings.bind(null, slug)} />
    </>
  );
}
