"use client";

import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { initialActionState } from "@/lib/types";
import { sendPasswordReset, sendSignInLink, signInWithPassword } from "./actions";

type Mode = "password" | "link" | "reset";

const LINK_ERRORS: Record<string, string> = {
  link: "That link is invalid or has expired. Request a new one below.",
};

const TITLES: Record<Mode, { title: string; description: string }> = {
  password: { title: "Sign In", description: "Use the email your agency invited." },
  link: { title: "Email Me a Sign-In Link", description: "We'll send a one-time link to your inbox." },
  reset: { title: "Reset Your Password", description: "We'll email you a link to choose a new one." },
};

export function LoginForm() {
  const params = useSearchParams();
  const next = params.get("next") ?? "";
  const linkError = LINK_ERRORS[params.get("error") ?? ""];
  const [mode, setMode] = useState<Mode>("password");

  const [pwState, pwAction] = useActionState(signInWithPassword, initialActionState);
  const [linkState, linkAction] = useActionState(sendSignInLink, initialActionState);
  const [resetState, resetAction] = useActionState(sendPasswordReset, initialActionState);

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h1">{TITLES[mode].title}</CardTitle>
        <CardDescription>{TITLES[mode].description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {linkError && <FormMessage state={{ ok: false, message: linkError }} />}

        {mode === "password" && (
          <form action={pwAction} className="space-y-4">
            <input type="hidden" name="next" value={next} />
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" autoComplete="email" required />
              <FieldError state={pwState} name="email" />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <button
                  type="button"
                  className="text-xs text-muted-foreground underline-offset-4 hover:underline"
                  onClick={() => setMode("reset")}
                >
                  Forgot password?
                </button>
              </div>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
              <FieldError state={pwState} name="password" />
            </div>
            <FormMessage state={pwState} />
            <SubmitButton className="w-full" pendingLabel="Signing in…">
              Sign in
            </SubmitButton>
          </form>
        )}

        {mode === "link" && (
          <form action={linkAction} className="space-y-4">
            <input type="hidden" name="next" value={next} />
            <div className="space-y-2">
              <Label htmlFor="link-email">Email</Label>
              <Input id="link-email" name="email" type="email" autoComplete="email" required />
              <FieldError state={linkState} name="email" />
            </div>
            <FormMessage state={linkState} />
            <SubmitButton className="w-full" pendingLabel="Sending…">
              Send link
            </SubmitButton>
          </form>
        )}

        {mode === "reset" && (
          <form action={resetAction} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="reset-email">Email</Label>
              <Input id="reset-email" name="email" type="email" autoComplete="email" required />
              <FieldError state={resetState} name="email" />
            </div>
            <FormMessage state={resetState} />
            <SubmitButton className="w-full" pendingLabel="Sending…">
              Send reset link
            </SubmitButton>
          </form>
        )}

        <div className="flex flex-col items-center gap-1 pt-2 text-sm">
          {mode !== "password" && (
            <Button variant="link" size="sm" onClick={() => setMode("password")}>
              Sign in with a password
            </Button>
          )}
          {mode !== "link" && (
            <Button variant="link" size="sm" onClick={() => setMode("link")}>
              Email me a sign-in link instead
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
