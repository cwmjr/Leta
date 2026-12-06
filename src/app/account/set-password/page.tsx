import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { SetPasswordForm } from "./set-password-form";

export const metadata: Metadata = { title: "Set Your Password" };

export default function SetPasswordPage() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-8 bg-muted/40 px-4 py-12">
      <header>
        <Link href="/" aria-label="Elassan home">
          <Logo className="text-lg" />
        </Link>
      </header>
      <main className="w-full max-w-sm">
        <Card>
          <CardHeader>
            <CardTitle as="h1">Set Your Password</CardTitle>
            <CardDescription>You&apos;ll use it with your email to sign in.</CardDescription>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<Skeleton className="h-64 w-full" />}>
              <FormWithUser />
            </Suspense>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

async function FormWithUser() {
  const user = await requireUser("/account/set-password");
  return <SetPasswordForm fullName={user.fullName} />;
}
