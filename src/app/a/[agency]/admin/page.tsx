import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronRightIcon } from "lucide-react";
import { PageHeader } from "@/components/shell/empty-state";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { LIBRARY_SECTIONS } from "@/lib/library/sections";
import { requireMembership } from "@/lib/tenant/guards";

export const metadata: Metadata = { title: "More Settings" };

export default function MoreSettings({ params }: PageProps<"/a/[agency]/admin">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

type Place = { href: string; label: string; about: string };

/** Everything that isn't on Build, People, Review or Results, in three groups, for when an admin wants the detail. */
async function Content({ params }: Pick<PageProps<"/a/[agency]/admin">, "params">) {
  const { agency: slug } = await params;
  await requireMembership(slug, ["admin"]);
  const base = `/a/${slug}`;
  const groups: { title: string; note: string; places: Place[] }[] = [
    {
      title: "Your Library",
      note: "What Build set up, part by part.",
      places: [
        { href: `${base}/admin/library`, label: "Library overview", about: "Every part, with what's in it, and AI's suggestions." },
        ...LIBRARY_SECTIONS.map((s) => ({ href: `${base}/admin/library${s.path}`, label: s.label, about: s.about })),
      ],
    },
    {
      title: "Training in Detail",
      note: "The full editors behind Lessons and tests.",
      places: [
        { href: `${base}/studio`, label: "Modules and lessons", about: "Every topic's lessons, their order, and what must be finished first." },
        { href: `${base}/studio/scenarios`, label: "Tests", about: "Every scenario, including ones not tied to a topic, and practice ones." },
        { href: `${base}/studio/courses`, label: "Courses", about: "Bundles of topics and lessons to assign together." },
        { href: `${base}/studio/compliance`, label: "Compliance checks", about: "What the checks found in published training, and what was decided." },
      ],
    },
    {
      title: "Your Agency",
      note: "How Elassan works for your agency.",
      places: [
        { href: `${base}/admin/settings`, label: "Agency settings", about: "Name, menu color, what FTOs may do, and support access." },
        { href: `${base}/admin/ai`, label: "AI use", about: "What AI has cost this month, and the budget." },
        { href: `${base}/admin/activity`, label: "Activity log", about: "Who changed what, and when." },
        { href: "/account/notifications", label: "Your email notices", about: "Which emails you get." },
      ],
    },
  ];

  return (
    <>
      <PageHeader title="More Settings" description="Most of the time, Build, People, Review and Results are all you need. Everything else is here." />
      <div className="grid items-start gap-6 lg:grid-cols-3">
        {groups.map((g) => (
          <section key={g.title} aria-labelledby={`group-${g.title}`} className="space-y-3 rounded-xl border bg-card p-4">
            <div>
              <h2 id={`group-${g.title}`} className="font-semibold">
                {g.title}
              </h2>
              <p className="text-sm text-muted-foreground">{g.note}</p>
            </div>
            <ul className="-mx-2">
              {g.places.map((p) => (
                <li key={p.href}>
                  <Link href={p.href} className="flex items-center gap-2 rounded-lg px-2 py-2 hover:bg-accent/40">
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{p.label}</span>
                      <span className="block text-xs text-muted-foreground">{p.about}</span>
                    </span>
                    <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
