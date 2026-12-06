import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getMyMemberships, requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { NoticesForm, type NoticeChoice } from "./notices-form";

export const metadata: Metadata = { title: "Email Notices" };

export default function NotificationsPage() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-8 bg-muted/40 px-4 py-12">
      <header>
        <Link href="/" aria-label="Elassan home">
          <Logo className="text-lg" />
        </Link>
      </header>
      <main className="w-full max-w-md">
        <Card>
          <CardHeader>
            <CardTitle as="h1">Email Notices</CardTitle>
            <CardDescription>What Elassan emails you about. Invitations and sign-in links always come.</CardDescription>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<Skeleton className="h-48 w-full" />}>
              <Choices />
            </Suspense>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

async function Choices() {
  const user = await requireUser("/account/notifications");
  const supabase = await createClient();
  const [{ data: saved }, memberships] = await Promise.all([supabase.from("notice_settings").select("new_work, reviews, summary").eq("user_id", user.id).maybeSingle(), getMyMemberships()]);
  const roles = new Set(memberships.filter((m) => m.status !== "disabled").map((m) => m.role));
  // Everyone sees what they'd get; the ones that don't apply to their roles are left out.
  const choices: NoticeChoice[] = [
    ...(roles.has("trainee") ? [{ name: "new_work" as const, label: "New work and reviews", hint: "When someone assigns you work, and when a reviewer approves your test or sends it back.", on: saved?.new_work ?? true }] : []),
    ...(roles.has("fto") || roles.has("admin") ? [{ name: "reviews" as const, label: "Tests to review", hint: "Each morning that tests are waiting for you, a list of them.", on: saved?.reviews ?? true }] : []),
    ...(roles.has("admin") ? [{ name: "summary" as const, label: "Weekly summary", hint: "On Mondays: tests handed in and reviewed, what's waiting, and AI spending.", on: saved?.summary ?? true }] : []),
  ];
  const back = memberships.length === 1 ? `/a/${memberships[0].agency.slug}` : "/select-agency";
  return (
    <div className="space-y-4">
      {choices.length ? (
        <NoticesForm choices={choices} />
      ) : (
        <p className="text-sm text-muted-foreground">You&apos;re not in an agency now, so Elassan has nothing to email you about.</p>
      )}
      <Link href={back} className="inline-block text-sm text-muted-foreground hover:underline">
        ← Back to Elassan
      </Link>
    </div>
  );
}
