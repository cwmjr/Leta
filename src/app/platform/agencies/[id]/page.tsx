import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { FormMessage } from "@/components/forms/form-message";
import { AiUsage } from "@/components/insights/ai-usage";
import { PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { getAiUsage } from "@/lib/insights/store";
import { isUuid } from "@/lib/learn/store";
import { createClient } from "@/lib/supabase/server";
import { listMyGrants } from "@/lib/support/store";
import { nowIso } from "@/lib/time";
import type { Agency, MemberStatus } from "@/lib/types";
import { inviteAgencyAdmin, updateAgency } from "../../actions";
import { AgencyEditForm, InviteAdminForm } from "./agency-forms";

export const metadata: Metadata = { title: "Agency" };

type AdminRow = {
  id: string;
  status: MemberStatus;
  profile: { full_name: string; email: string } | null;
};

export default function PlatformAgencyPage(props: PageProps<"/platform/agencies/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PlatformAgency {...props} />
    </Suspense>
  );
}

async function PlatformAgency({ params, searchParams }: PageProps<"/platform/agencies/[id]">) {
  const user = await requirePlatformAdmin();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const { invite_error } = await searchParams;
  const supabase = await createClient();

  const { data: agency } = await supabase
    .from("agencies")
    .select("id, name, slug, state, jurisdiction, status, is_demo, ai_monthly_budget_usd, created_at, settings, logo_path, primary_color")
    .eq("id", id)
    .maybeSingle();
  if (!agency) notFound();

  // Platform admins can see an agency's admins (names only), never its trainees or training data.
  const { data: adminData } = await supabase
    .from("memberships")
    .select("id, status, profile:profiles(full_name, email)")
    .eq("agency_id", id)
    .eq("role", "admin")
    .order("invited_at");
  const admins = (adminData ?? []) as unknown as AdminRow[];
  const a = agency as Agency;
  const [usage, [grant]] = await Promise.all([getAiUsage(id), listMyGrants(user.id, id)]);

  return (
    <>
      <Link
        href="/platform"
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" aria-hidden />
        All agencies
      </Link>
      <PageHeader
        title={a.name}
        description={
          <>
            /a/{a.slug} · created {new Date(a.created_at).toLocaleDateString("en-US", { dateStyle: "medium" })}
          </>
        }
        actions={
          <>
            {a.is_demo && <Badge variant="secondary">Demo agency</Badge>}
            <Badge variant={a.status === "active" ? "outline" : "destructive"}>
              {a.status === "active" ? "Active" : "Suspended"}
            </Badge>
          </>
        }
      />

      {invite_error && (
        <FormMessage
          className="mb-6"
          state={{
            ok: false,
            message: "The agency was created, but the admin invitation didn't send. Try again below.",
          }}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Agency Details</CardTitle>
            <CardDescription>Suspending an agency blocks all of its members immediately.</CardDescription>
          </CardHeader>
          <CardContent>
            <AgencyEditForm agency={a} action={updateAgency} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Agency Admins</CardTitle>
            <CardDescription>Admins invite and manage everyone else in their agency.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {admins.length === 0 ? (
              <p className="text-sm text-muted-foreground">No admins yet.</p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {admins.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span>
                      <span className="block font-medium">{m.profile?.full_name || "—"}</span>
                      <span className="text-xs text-muted-foreground">{m.profile?.email}</span>
                    </span>
                    <Badge variant={m.status === "disabled" ? "destructive" : "outline"}>
                      {m.status === "invited" ? "Invited" : m.status === "active" ? "Active" : "No access"}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
            <InviteAdminForm agencyId={a.id} action={inviteAgencyAdmin} />
          </CardContent>
        </Card>
      </div>

      <section aria-labelledby="support-title" className="mt-8 flex flex-wrap items-center gap-4 rounded-xl border bg-card p-4">
        <div className="min-w-60 flex-1 space-y-0.5">
          <h2 id="support-title" className="font-semibold">
            Support Access
          </h2>
          <p className="text-sm text-muted-foreground">
            {grant ? (
              <>
                An admin let you look until <LocalDate value={grant.expires_at} time />: {grant.reason} Everything you open is logged for them.
              </>
            ) : (
              "You can't see this agency's training. One of its admins can let you look for a while, under More settings → Agency settings → Support access."
            )}
          </p>
        </div>
        {grant && (
          <Link href={`/platform/agencies/${a.id}/support/overview`} prefetch={false} className={buttonVariants({ size: "sm" })}>
            Look at the agency
          </Link>
        )}
      </section>

      <section aria-labelledby="ai-title" className="mt-8 space-y-3">
        <h2 id="ai-title" className="text-lg font-semibold">
          AI Use
        </h2>
        <AiUsage report={usage} now={nowIso()} />
      </section>
    </>
  );
}
