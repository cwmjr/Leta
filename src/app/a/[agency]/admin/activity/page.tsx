import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HistoryIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { describeAction, describeDetails, peopleIn, type LoggedEvent } from "@/lib/insights/events";
import { peopleNames } from "@/lib/scenarios/store";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";

export const metadata: Metadata = { title: "Activity" };

type Props = PageProps<"/a/[agency]/admin/activity">;

export default function ActivityPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const PAGE = 50;

async function Content({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const { before } = await searchParams;
  const from = typeof before === "string" && /^\d{1,18}$/.test(before) ? Number(before) : null;
  const supabase = await createClient();
  let query = supabase.from("audit_events").select("id, actor_id, action, target_type, target_id, details, created_at").eq("agency_id", agency.id);
  if (from) query = query.lt("id", from);
  const { data } = await query.order("id", { ascending: false }).limit(PAGE + 1);
  const events = ((data ?? []) as LoggedEvent[]).slice(0, PAGE);
  const targets = (type: string) => events.flatMap((e) => (e.target_type === type && e.target_id ? [e.target_id] : []));
  const [{ data: members }, { data: work }] = await Promise.all([
    supabase.from("memberships").select("id, user_id").eq("agency_id", agency.id).in("id", targets("membership")),
    supabase.from("submissions").select("id, user_id").eq("agency_id", agency.id).in("id", targets("submission")),
  ]);
  const userOf = new Map([...(members ?? []), ...(work ?? [])].map((r) => [r.id as string, r.user_id as string]));
  const names = await peopleNames(events.flatMap((e) => [e.actor_id, ...peopleIn(e, userOf)]));
  const more = (data ?? []).length > PAGE;
  return (
    <>
      <PageHeader title="Activity" description="Publishing, people, settings and other changes, with who made them and why." />
      {events.length === 0 ? (
        <EmptyState icon={HistoryIcon} title="Nothing yet">
          Changes to your agency show up here.
        </EmptyState>
      ) : (
        <div className="max-w-3xl space-y-4">
          <ul className="divide-y rounded-xl border text-sm">
            {events.map((e) => {
              const { about, reason } = describeDetails(e.details);
              const who = peopleIn(e, userOf).map((id) => names.get(id) ?? "someone who has left").join(" and ");
              return (
                <li key={e.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-2.5">
                  <div className="min-w-60 flex-1">
                    <p>
                      <span className="font-medium">{describeAction(e.action)}</span>
                      {(about || who) && `: ${[about, who].filter(Boolean).join(", ")}`}
                    </p>
                    {reason && <p className="text-muted-foreground">Because: {reason}</p>}
                    <p className="text-xs text-muted-foreground">{e.actor_id ? (names.get(e.actor_id) ?? "Platform administrator, or someone who has left") : "Someone whose account is gone"}</p>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    <LocalDate value={e.created_at} time />
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="flex gap-2">
            {from && (
              <Link href={`/a/${slug}/admin/activity`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                Newest
              </Link>
            )}
            {more && (
              <Link href={`/a/${slug}/admin/activity?before=${events.at(-1)!.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                Earlier
              </Link>
            )}
          </div>
        </div>
      )}
    </>
  );
}
