import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { TreatmentBadge } from "@/components/law/badges";
import { OpinionText } from "@/components/law/law-text";
import { QuotedList } from "@/components/law/quoted-list";
import { closedBook } from "@/components/scenario/closed-book";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { loadOpinionText } from "@/lib/law/ingest-case";
import { getCase } from "@/lib/law/queries";
import { caseCitation } from "@/lib/law/types";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";

export const metadata: Metadata = { title: "Case" };

type Props = PageProps<"/a/[agency]/law/cases/[caseId]">;

export default function CasePage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const { agency: slug, caseId } = await params;
  const { agency, membership, user } = await requireMembership(slug);
  const closed = await closedBook(slug, agency.id, user.id, "library");
  if (closed) return closed;
  const c = await getCase(caseId);
  if (c.agency_id !== null && c.agency_id !== agency.id) notFound();
  const supabase = await createClient();
  const [opinion, { data: training }] = await Promise.all([
    loadOpinionText(supabase, c.id),
    supabase.from("agency_training_cases").select("note").eq("agency_id", agency.id).eq("case_id", c.id).maybeSingle(),
  ]);
  const isAdmin = membership.role === "admin";
  const verified = c.summary_status === "verified";
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/a/${slug}/law`} className="text-muted-foreground hover:underline">
          ← Law
        </Link>
      </p>
      <PageHeader
        title={c.name}
        description={[caseCitation(c), c.court].filter(Boolean).join(" · ")}
        actions={
          isAdmin && (
            <Link href={`/a/${slug}/admin/library/cases/${c.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Open in library
            </Link>
          )
        }
      />
      <div className="max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <TreatmentBadge treatment={c.treatment} />
          {!training && <Badge variant="secondary">Outside your agency&apos;s training set</Badge>}
          {c.topics.map((t) => (
            <Badge key={t} variant="outline">
              {t}
            </Badge>
          ))}
        </div>
        {c.treatment_note && <p className="text-sm">{c.treatment_note}</p>}
        {verified ? (
          <section className="space-y-4 rounded-xl border bg-card p-4">
            <div className="space-y-1">
              <h2 className="font-medium">Holding</h2>
              <p className="text-sm">{c.holding}</p>
            </div>
            {c.rules.length > 0 && (
              <div className="space-y-2">
                <h2 className="font-medium">What you must do or show</h2>
                <QuotedList items={c.rules} />
              </div>
            )}
            {c.summary && (
              <div className="space-y-1">
                <h2 className="font-medium">Summary</h2>
                <p className="text-sm whitespace-pre-line">{c.summary}</p>
              </div>
            )}
          </section>
        ) : (
          <p className="text-sm text-muted-foreground">This case&apos;s brief hasn&apos;t been verified yet, so only the opinion is shown.</p>
        )}
        {opinion && (
          <details className="rounded-xl border p-4" open={!verified}>
            <summary className="cursor-pointer font-medium">Full opinion</summary>
            <div className="pt-4">
              <OpinionText text={opinion} />
            </div>
          </details>
        )}
      </div>
    </>
  );
}
