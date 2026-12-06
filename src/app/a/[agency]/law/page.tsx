import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BookMarkedIcon } from "lucide-react";
import { TreatmentBadge } from "@/components/law/badges";
import { closedBook } from "@/components/scenario/closed-book";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { listTrainingCases, listTrainingStatutes, type TrainingCaseRow, type TrainingStatuteRow } from "@/lib/law/training";
import { caseCitation } from "@/lib/law/types";
import { isAiConfigured } from "@/lib/ai/gateway";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";

export const metadata: Metadata = { title: "Law" };

type Props = PageProps<"/a/[agency]/law">;

export default function LawPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function Group({ slug, title, statutes, cases }: { slug: string; title: string; statutes: TrainingStatuteRow[]; cases: TrainingCaseRow[] }) {
  if (statutes.length + cases.length === 0) return null;
  return (
    <section className="space-y-3" aria-label={title}>
      <h2 className="text-lg font-semibold">{title}</h2>
      <ul className="divide-y rounded-xl border">
        {statutes.map((s) => (
          <li key={s.id} className="px-4 py-2.5 text-sm">
            <Link href={`/a/${slug}/law/sections/${s.law_section_id}`} className="font-medium hover:underline">
              {s.section.citation} {s.section.heading}
            </Link>
            <p className="text-xs text-muted-foreground">{s.section.source.title}</p>
          </li>
        ))}
        {cases.map((c) => (
          <li key={c.id} className="space-y-0.5 px-4 py-2.5 text-sm">
            <p className="flex flex-wrap items-center gap-2">
              <Link href={`/a/${slug}/law/cases/${c.case_id}`} className="font-medium hover:underline">
                {c.caseLaw.name}
              </Link>
              <span className="text-xs text-muted-foreground">{caseCitation(c.caseLaw)}</span>
              {(c.caseLaw.treatment === "limited" || c.caseLaw.treatment === "overruled") && <TreatmentBadge treatment={c.caseLaw.treatment} />}
            </p>
            {c.caseLaw.summary_status === "verified" && <p className="text-muted-foreground">{c.caseLaw.holding}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Content({ params, searchParams }: Props) {
  const { agency: slug } = await params;
  const { agency, membership, user } = await requireMembership(slug);
  const closed = await closedBook(slug, agency.id, user.id, "library");
  if (closed) return closed;
  const supabase = await createClient();
  const [statutes, cases, { data: categories }, tutorClosed, { lookup }] = await Promise.all([
    listTrainingStatutes(agency.id),
    listTrainingCases(agency.id),
    supabase.from("categories").select("id, name").eq("agency_id", agency.id).is("archived_at", null).order("sort_order").order("name"),
    closedBook(slug, agency.id, user.id, "tutor"),
    searchParams,
  ]);
  const query = typeof lookup === "string" ? lookup.slice(0, 160).trim() : "";
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) => words.every((word) => text.toLowerCase().includes(word));
  const foundStatutes = query ? statutes.filter((s) => matches(`${s.section.citation} ${s.section.heading ?? ""} ${s.section.source.title}`)) : [];
  const foundCases = query ? cases.filter((c) => matches(`${c.caseLaw.name} ${caseCitation(c.caseLaw)}`)) : [];
  const canAsk = !tutorClosed && isAiConfigured();
  const groups = (categories ?? []).map((c) => ({
    id: c.id as string,
    name: c.name as string,
    statutes: statutes.filter((s) => s.categoryIds.includes(c.id)),
    cases: cases.filter((x) => x.categoryIds.includes(c.id)),
  }));
  const shown = new Set(groups.map((g) => g.id));
  const uncategorized = <T extends { categoryIds: string[] }>(rows: T[]) => rows.filter((r) => !r.categoryIds.some((id) => shown.has(id)));

  return (
    <>
      <PageHeader title="Law" description="The statutes and cases your agency trains on." />
      <form action={`/a/${slug}/law`} method="get" aria-label="Search statutes and cases" className="mb-4 flex max-w-3xl flex-wrap items-center gap-2">
        <Input type="search" name="lookup" defaultValue={query} maxLength={160} aria-label="Search statutes and cases" placeholder="Enter a citation or name" className="min-w-44 flex-1" />
        <Button type="submit">Search</Button>
        {query && <Link href={`/a/${slug}/law`} className="px-2 text-sm underline">Clear</Link>}
      </form>
      {canAsk && (
        <details className="mb-6 max-w-3xl rounded-xl border bg-card px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">Ask the tutor</summary>
          <div className="mt-3 space-y-3">
            <form action={`/a/${slug}/tutor`} method="get" className="flex flex-col gap-2 sm:flex-row">
              <Input name="q" required maxLength={2000} aria-label="Your question" placeholder="Ask about your agency's law or policy" className="flex-1" />
              <Button type="submit">Ask</Button>
            </form>
            <Link href={`/a/${slug}/tutor`} className="text-sm underline">Past questions</Link>
          </div>
        </details>
      )}
      {query ? (foundStatutes.length + foundCases.length > 0 ? (
        <Group slug={slug} title="Search results" statutes={foundStatutes} cases={foundCases} />
      ) : (
        <EmptyState icon={BookMarkedIcon} title="No matches">Try a shorter name or a different citation.</EmptyState>
      )) : statutes.length + cases.length === 0 ? (
        <EmptyState icon={BookMarkedIcon} title="Nothing here yet">
          {membership.role === "admin" ? (
            <>
              Choose statutes and cases for your{" "}
              <Link href={`/a/${slug}/admin/library/training-set`} className="underline">
                training set
              </Link>
              , and they&apos;ll appear here for everyone.
            </>
          ) : (
            "When your agency chooses the statutes and cases it trains on, they'll appear here."
          )}
        </EmptyState>
      ) : (
        <div className="space-y-8">
          {groups.map((g) => (
            <Group key={g.id} slug={slug} title={g.name} statutes={g.statutes} cases={g.cases} />
          ))}
          <Group slug={slug} title={groups.some((g) => g.statutes.length + g.cases.length > 0) ? "Other" : "Statutes and cases"} statutes={uncategorized(statutes)} cases={uncategorized(cases)} />
        </div>
      )}
    </>
  );
}
