import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";
import { Stats, tests } from "@/components/insights/figures";
import { PageHeader } from "@/components/shell/empty-state";
import { concerns, percentText } from "@/lib/insights/mastery";
import { getTrainingStatus, listTrainees } from "@/lib/insights/store";
import type { AgencyContext } from "@/lib/tenant/guards";
import { nowIso } from "@/lib/time";
import { AttentionList, loadAttention } from "./attention";

const MAX_PEOPLE = 5;

/** An FTO's home: what needs them, which of their trainees to check on, and how their trainees are doing. */
export async function StaffHome({ ctx, greeting }: { ctx: AgencyContext; greeting: string }) {
  const { agency } = ctx;
  const base = `/a/${agency.slug}`;
  const now = Date.parse(nowIso());
  const [notices, status, trainees] = await Promise.all([loadAttention(ctx), getTrainingStatus(agency.id), listTrainees(agency.id)]);
  const people = status.each.flatMap((s) => (trainees.has(s.userId) ? [{ ...s, name: trainees.get(s.userId)!.name, concerns: concerns(s, now) }] : []));
  const needLook = people.filter((p) => p.concerns.length).sort((a, b) => b.concerns.length - a.concerns.length || b.overdue - a.overdue || a.name.localeCompare(b.name));
  const tested = people.filter((p) => p.percent !== null);

  return (
    <>
      <PageHeader title={greeting} description={`${agency.name} · FTO`} />
      <div className="space-y-8">
        <section aria-labelledby="attention-title" className="space-y-3">
          <h2 id="attention-title" className="text-lg font-semibold">
            Needs Your Attention
          </h2>
          <AttentionList notices={notices} />
        </section>
        <section aria-labelledby="look-title" className="space-y-3">
          <h2 id="look-title" className="text-lg font-semibold">
            Trainees to Check On
          </h2>
          {needLook.length === 0 ? (
            <p className="rounded-xl border p-4 text-sm text-muted-foreground">{people.length ? "Everyone is on track." : "An agency admin pairs trainees with you."}</p>
          ) : (
            <ul className="divide-y rounded-xl border">
              {needLook.slice(0, MAX_PEOPLE).map((p) => (
                <li key={p.userId}>
                  <Link href={`${base}/trainees/${p.userId}`} className="flex items-center gap-3 px-4 py-3 hover:bg-accent/40">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{p.name}</span>
                      <span className="block text-xs text-muted-foreground">{p.concerns.join(" · ")}</span>
                    </span>
                    <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {needLook.length > MAX_PEOPLE && (
            <Link href={`${base}/trainees`} className="text-sm underline">
              And {needLook.length - MAX_PEOPLE} more
            </Link>
          )}
        </section>
        <Stats
          items={[
            { label: "My Trainees", value: String(people.length), href: `${base}/trainees` },
            { label: "Average on Tests", value: tested.length ? percentText(tested.reduce((n, p) => n + p.percent! * p.tests, 0) / tested.reduce((n, p) => n + p.tests, 0)) : "–", href: `${base}/trainees/results`, note: tested.length ? tests(tested.reduce((n, p) => n + p.tests, 0)) : "No finished tests yet" },
            { label: "Overdue", value: String(people.filter((p) => p.overdue).length), note: people.some((p) => p.overdue) ? "trainees with work past due" : "Nobody is behind" },
          ]}
        />
      </div>
    </>
  );
}
