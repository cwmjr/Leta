"use client";

import Link from "next/link";
import { useEffect } from "react";
import { CircleAlertIcon, CompassIcon } from "lucide-react";
import { EmptyState } from "@/components/shell/empty-state";
import { Button, buttonVariants } from "@/components/ui/button";

export function NotFoundMessage() {
  return (
    <EmptyState icon={CompassIcon} title="This page isn't here" as="h1">
      <p>It may have been moved or deleted, or it isn&apos;t for you to see. If someone sent you the address, ask them to check it.</p>
      <Link href="/" className={buttonVariants({ variant: "outline", size: "sm", className: "mt-4" })}>
        Go to the start
      </Link>
    </EmptyState>
  );
}

/** For anything that goes wrong while a page is being made. The code is what's in the server's log. */
export function ErrorMessage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error && typeof error === "object" && "digest" in error ? String(error.digest) : "";
  return (
    <div role="alert">
      <EmptyState icon={CircleAlertIcon} title="Something went wrong on our side" as="h1">
        <p>Nothing you saved is lost. Try again, and if it keeps happening, tell your agency admin{digest && " and give them this code"}.</p>
        {digest && <p className="mt-2 font-mono text-xs">{digest}</p>}
        <Button variant="outline" size="sm" className="mt-4" onClick={() => retry()}>
          Try again
        </Button>
      </EmptyState>
    </div>
  );
}
