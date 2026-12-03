import "server-only";
import Link from "next/link";
import { BookLockIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/shell/empty-state";
import { openTest } from "@/lib/scenarios/store";

/** What a page shows instead while the member has a test open that doesn't allow it, or null when it's fine. */
export async function closedBook(slug: string, agencyId: string, userId: string, what: "library" | "tutor") {
  const test = await openTest(agencyId, userId);
  if (!test || (what === "library" && !test.libraryClosed)) return null;
  return (
    <EmptyState icon={BookLockIcon} title={test.libraryClosed ? "You have a closed-book test open" : "The tutor is off during your test"}>
      <p className="mb-4">This opens again when you&apos;ve handed in &ldquo;{test.title}&rdquo;.</p>
      <Link href={`/a/${slug}/test/work/${test.id}`} className={buttonVariants({ size: "sm" })}>
        Back to the test
      </Link>
    </EmptyState>
  );
}
