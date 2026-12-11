import { Suspense } from "react";
import { SectionNav, type NavGroup } from "@/components/shell/section-nav";
import { LIBRARY_GROUPS, LIBRARY_SECTIONS } from "@/lib/library/sections";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";

export default function LibraryLayout({ children, params }: LayoutProps<"/a/[agency]/admin/library">) {
  return (
    <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
      <aside className="lg:sticky lg:top-20 lg:self-start">
        <Suspense fallback={<div className="h-9" />}>
          <LibraryNav params={params} />
        </Suspense>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

async function LibraryNav({ params }: { params: Promise<{ agency: string }> }) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const { count } = await supabase.from("ai_proposals").select("id", { count: "exact", head: true }).eq("agency_id", agency.id).eq("status", "pending");
  const base = `/a/${slug}/admin/library`;
  const groups: NavGroup[] = [
    {
      items: [
        { href: base, label: "Overview", exact: true, also: [`${base}/ai-setup`] },
        // Everything AI suggested from the documents, to accept in one place. Only while some are waiting.
        ...((count ?? 0) > 0 ? [{ href: `${base}/suggestions`, label: `AI suggestions (${count})` }] : []),
      ],
    },
    ...LIBRARY_GROUPS.map((g) => ({
      title: g.title,
      items: LIBRARY_SECTIONS.filter((s) => s.group === g.id).map((s) => ({ href: `${base}${s.path}`, label: s.label, also: s.also?.map((a) => `${base}${a}`) })),
    })),
  ];
  return <SectionNav label="Library" groups={groups} />;
}
