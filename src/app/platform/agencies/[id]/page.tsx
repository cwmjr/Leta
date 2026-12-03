import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormMessage } from "@/components/forms/form-message";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { Suspense } from "react";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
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
  await requirePlatformAdmin();
  const { id } = await params;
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
            <CardTitle>Agency details</CardTitle>
            <CardDescription>Suspending an agency blocks all of its members immediately.</CardDescription>
          </CardHeader>
          <CardContent>
            <AgencyEditForm agency={a} action={updateAgency} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Agency admins</CardTitle>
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
    </>
  );
}
