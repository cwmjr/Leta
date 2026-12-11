import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CheckCircle2Icon } from "lucide-react";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { AiProposals } from "@/components/library/ai-proposals";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { PROPOSAL_ORDER } from "@/lib/library/proposals";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { acceptAllPending, dismissAllPending } from "../proposal-actions";

export const metadata: Metadata = { title: "AI Suggestions" };
// Accepting many suggestions writes each to the library in turn.
export const maxDuration = 120;

export default function SuggestionsPage({ params }: PageProps<"/a/[agency]/admin/library/suggestions">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

/** Everything AI suggested from the agency's documents, in one place, in the order it has to be accepted. */
async function Content({ params }: Pick<PageProps<"/a/[agency]/admin/library/suggestions">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { data } = await supabase.from("ai_proposals").select("quote_verified").eq("agency_id", agency.id).eq("status", "pending").limit(500);
  const waiting = data ?? [];
  const ready = waiting.filter((p) => p.quote_verified).length;
  const base = `/a/${slug}/admin/library`;

  return (
    <>
      <PageHeader
        title="AI Suggestions"
        description="What AI found in your documents for the library, each with the passage it's based on. Nothing is added until you accept it, and you can change anything afterwards."
        actions={
          waiting.length > 0 && (
            <>
              <ConfirmActionButton label="Dismiss all" variant="ghost" action={dismissAllPending.bind(null, slug)} confirm={`Dismiss All ${waiting.length} Suggestions? You can ask AI for new ones from the Library's overview.`}>
                Dismiss all
              </ConfirmActionButton>
              {ready > 0 && (
                <ConfirmActionButton
                  label={ready === 1 ? "Accept it" : `Accept all ${ready}`}
                  variant="default"
                  action={acceptAllPending.bind(null, slug)}
                  confirm={`Accept ${ready === 1 ? "This Suggestion" : `All ${ready} Suggestions`}? ${ready === 1 ? "It's" : "They're"} added to your library, categories and events first, since the rest use them.${waiting.length > ready ? ` ${waiting.length - ready === 1 ? "One has a quote" : `${waiting.length - ready} have quotes`} that wasn't found in the document, so ${waiting.length - ready === 1 ? "it stays" : "they stay"} here for you to check.` : ""}`}
                >
                  {ready === 1 ? "Accept it" : `Accept all ${ready}`}
                </ConfirmActionButton>
              )}
            </>
          )
        }
      />
      {waiting.length === 0 ? (
        <p className="flex items-center gap-2 rounded-xl border p-4 text-sm">
          <CheckCircle2Icon className="size-4 text-emerald-600" aria-hidden />
          Nothing is waiting. Ask AI to read your documents again from the{" "}
          <Link href={base} className="underline">
            overview
          </Link>
          .
        </p>
      ) : (
        <AiProposals slug={slug} agencyId={agency.id} kinds={PROPOSAL_ORDER} />
      )}
    </>
  );
}
