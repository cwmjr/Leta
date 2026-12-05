import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Building2Icon, ChevronRightIcon, ShieldIcon } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shell/empty-state";
import { getMyMemberships, isPlatformAdmin, requireUser } from "@/lib/auth/dal";
import { ROLE_LABELS } from "@/lib/types";

export const metadata: Metadata = { title: "Choose an agency" };

export default function SelectAgencyPage() {
  return (
    <div className="flex flex-1 flex-col items-center bg-muted/40 px-4 py-16">
      <main className="w-full max-w-lg space-y-6">
        <Logo className="text-lg" />
        <Suspense fallback={<Skeleton className="h-48 w-full rounded-xl" />}>
          <AgencyList />
        </Suspense>
      </main>
    </div>
  );
}

async function AgencyList() {
  const user = await requireUser("/select-agency");
  const [memberships, platformAdmin] = await Promise.all([getMyMemberships(), isPlatformAdmin()]);

  // One agency and nothing else to choose: go straight there.
  if (memberships.length === 1 && !platformAdmin && memberships[0].agency.status === "active") {
    redirect(`/a/${memberships[0].agency.slug}`);
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Welcome{user.fullName ? `, ${user.fullName}` : ""}</h1>
        <p className="text-sm text-muted-foreground">Choose where you want to work.</p>
      </div>

      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {platformAdmin && (
          <li>
            <Link href="/platform" className="flex items-center gap-3 px-4 py-3 hover:bg-muted/60">
              <ShieldIcon className="size-5 text-primary" aria-hidden />
              <span className="flex-1">
                <span className="block font-medium">Platform admin</span>
                <span className="text-xs text-muted-foreground">Agencies, shared law library, usage</span>
              </span>
              <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        )}
        {memberships.map((m) => (
          <li key={m.id}>
            {m.agency.status === "active" ? (
              <Link
                href={`/a/${m.agency.slug}`}
                className="flex items-center gap-3 px-4 py-3 hover:bg-muted/60"
              >
                <Building2Icon className="size-5 text-muted-foreground" aria-hidden />
                <span className="flex-1">
                  <span className="block font-medium">{m.agency.name}</span>
                  <span className="text-xs text-muted-foreground">{ROLE_LABELS[m.role]}</span>
                </span>
                {m.agency.is_demo && <Badge variant="secondary">Demo</Badge>}
                <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
              </Link>
            ) : (
              <div className="flex items-center gap-3 px-4 py-3 opacity-70">
                <Building2Icon className="size-5 text-muted-foreground" aria-hidden />
                <span className="flex-1">
                  <span className="block font-medium">{m.agency.name}</span>
                  <span className="text-xs text-muted-foreground">Access suspended</span>
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>

      {memberships.length === 0 && !platformAdmin && (
        <EmptyState icon={Building2Icon} title="You're not in any agency yet">
          Ask your agency admin to invite this email address: {user.email}
        </EmptyState>
      )}

      <form action="/auth/signout" method="post" className="text-center">
        <button type="submit" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          Sign out
        </button>
      </form>
    </div>
  );
}
