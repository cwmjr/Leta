import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { StepCard } from "@/components/build/step-page";
import { listLessons, listModules, mayPublish } from "@/lib/learn/store";
import { createClient } from "@/lib/supabase/server";
import type { AgencyContext } from "@/lib/tenant/guards";

const n = (count: number, one: string) => `${count} ${count === 1 ? one : `${one}s`}`;

/** What's been made: each topic with its lessons and test, and where it stands. With a limit, the newest ones. */
export async function TopicList({ ctx: { agency, membership }, limit }: { ctx: AgencyContext; limit?: number }) {
  const supabase = await createClient();
  const [modules, lessons, { data: tests }] = await Promise.all([
    listModules(agency.id),
    listLessons(agency.id),
    supabase.from("scenarios").select("id, module_id, current_version_id").eq("agency_id", agency.id).is("archived_at", null).not("module_id", "is", null),
  ]);
  const topics = modules
    .filter((m) => m.status !== "archived")
    .map((m) => {
      const own = lessons.filter((l) => l.module_id === m.id && !l.archived_at);
      const test = (tests ?? []).filter((t) => t.module_id === m.id);
      const parts = [...own, ...test];
      return { module: m, lessons: own.length, tests: test.length, live: m.status === "published" && own.length > 0 && parts.every((p) => p.current_version_id) };
    });
  if (limit && topics.length === 0) return null;
  // New topics go at the end of the order trainees see, so the newest are the last.
  const shown = limit ? topics.slice(-limit).reverse() : topics;
  const base = `/a/${agency.slug}/build/training`;

  return (
    <StepCard id="topics-title" title="Your Lessons" note={mayPublish(agency, membership.role) ? "Open one to read it, publish it and assign it." : "Open one to read it. An agency admin publishes it."}>
      {topics.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-5 text-sm text-muted-foreground">None yet.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {shown.map((t) => (
            <li key={t.module.id}>
              <Link href={`${base}/${t.module.id}`} className="flex flex-wrap items-center gap-3 px-3 py-3 hover:bg-accent/40">
                <span className="min-w-56 flex-1">
                  <span className="block font-medium">{t.module.title}</span>
                  <span className="block text-xs text-muted-foreground">{[n(t.lessons, "lesson"), t.tests > 0 && n(t.tests, "test")].filter(Boolean).join(" · ")}</span>
                </span>
                {t.live ? <Badge className="bg-done text-white">Published</Badge> : t.module.status === "published" ? <Badge variant="secondary">Partly published</Badge> : <Badge variant="outline">To review</Badge>}
                <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {limit && topics.length > limit && (
        <p className="text-sm">
          <Link href={base} className="underline">
            See all {topics.length}
          </Link>
        </p>
      )}
    </StepCard>
  );
}
