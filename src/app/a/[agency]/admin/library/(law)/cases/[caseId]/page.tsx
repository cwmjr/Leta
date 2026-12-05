import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PlusIcon } from "lucide-react";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { CaseView } from "@/components/law/library-views";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { listTitles } from "@/lib/learn/check";
import { contentByLaw } from "@/lib/scenarios/usage";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { addCase, removeCases } from "../../training-set/actions";

export const metadata: Metadata = { title: "Case" };
export const maxDuration = 300;

type Props = PageProps<"/a/[agency]/admin/library/cases/[caseId]">;

export default function AgencyCasePage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, caseId } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { data: training } = await supabase.from("agency_training_cases").select("id").eq("agency_id", agency.id).eq("case_id", caseId).maybeSingle();
  const usedIn = training ? ((await contentByLaw(agency.id)).get(caseId) ?? []) : [];
  return (
    <CaseView
      agency={agency}
      slug={slug}
      id={caseId}
      trainingPanel={
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-muted/40 px-4 py-3 text-sm">
          <p className="flex-1">
            {training ? (
              <>
                This case is in your{" "}
                <Link href={`/a/${slug}/admin/library/training-set`} className="underline">
                  training set
                </Link>
                .
              </>
            ) : (
              "Add this case to your training set to use it in lessons, scenarios and the tutor."
            )}
          </p>
          {training ? (
            <ConfirmActionButton
              label="Remove from training set"
              action={removeCases.bind(null, slug, [caseId])}
              confirm={usedIn.length ? `Published lessons or scenarios rely on this case: ${listTitles(usedIn)}. They'll stay up and mark it as outside your training set. Remove it?` : undefined}
            >
              Remove
            </ConfirmActionButton>
          ) : (
            <ConfirmActionButton label="Add to training set" action={addCase.bind(null, slug, caseId)} variant="default">
              <PlusIcon aria-hidden />
              Add to training set
            </ConfirmActionButton>
          )}
        </div>
      }
    />
  );
}
