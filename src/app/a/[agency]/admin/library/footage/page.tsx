import type { Metadata } from "next";
import { Suspense } from "react";
import { VideoIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { listVideos } from "@/lib/scenarios/store";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { deleteFootage, playFootage, recordFootage, saveFootage } from "./actions";
import { FootageRow, UploadFootageForm } from "./footage-forms";

export const metadata: Metadata = { title: "Footage" };

const PURPOSES: Record<string, string> = { library: "from this page", studio: "while editing a scenario", test: "in a test", review: "while reviewing work" };

export default function FootagePage({ params }: PageProps<"/a/[agency]/admin/library/footage">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<PageProps<"/a/[agency]/admin/library/footage">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const [videos, { data: versions }, { data: log }] = await Promise.all([
    listVideos(agency.id),
    supabase.from("scenario_versions").select("video_id, scenario_id").eq("agency_id", agency.id).not("video_id", "is", null).neq("status", "retired").limit(1000),
    supabase.from("video_access_log").select("id, video_title, purpose, created_at, person:profiles(full_name, email)").eq("agency_id", agency.id).order("created_at", { ascending: false }).limit(50),
  ]);
  const uses = new Map<string, Set<string>>();
  for (const v of versions ?? []) uses.set(v.video_id, (uses.get(v.video_id) ?? new Set()).add(v.scenario_id));
  const today = new Date().toISOString().slice(0, 10);
  const views = (log ?? []) as unknown as { id: string; video_title: string; purpose: string; created_at: string; person: { full_name: string; email: string } | null }[];

  return (
    <>
      <PageHeader title="Footage" description="Your own training videos, for scenarios. They're private to your agency, play through links that last a few hours, and everyone who gets one is logged." />
      <div className="space-y-8">
        <UploadFootageForm agencyId={agency.id} record={recordFootage.bind(null, slug)} />
        {videos.length === 0 ? (
          <EmptyState icon={VideoIcon} title="No footage yet">
            Scenarios can also use YouTube videos, which need nothing uploaded.
          </EmptyState>
        ) : (
          <ul className="divide-y rounded-xl border">
            {videos.map((v) => (
              <FootageRow
                key={v.id}
                video={v}
                uses={uses.get(v.id)?.size ?? 0}
                overdue={v.delete_after !== null && v.delete_after < today}
                save={saveFootage.bind(null, slug, v.id)}
                remove={deleteFootage.bind(null, slug, v.id)}
                play={playFootage.bind(null, slug, v.id)}
              />
            ))}
          </ul>
        )}
        {videos.some((v) => v.delete_after) && <p className="text-xs text-muted-foreground">Elassan marks a video once its delete date has passed. It doesn&apos;t delete anything by itself.</p>}
        {views.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-medium">Who watched what (last {views.length})</summary>
            <ul className="mt-3 divide-y rounded-xl border text-sm">
              {views.map((w) => (
                <li key={w.id} className="flex flex-wrap items-baseline gap-x-3 px-4 py-2">
                  <span className="min-w-48 flex-1">
                    {w.person?.full_name || w.person?.email || "Someone who has left"} <span className="text-muted-foreground">opened</span> {w.video_title} <span className="text-muted-foreground">{PURPOSES[w.purpose]}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    <LocalDate value={w.created_at} />
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </>
  );
}
