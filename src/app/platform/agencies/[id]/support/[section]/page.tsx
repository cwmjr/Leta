import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EyeIcon } from "lucide-react";
import { PageHeader } from "@/components/shell/empty-state";
import { LocalDate } from "@/components/shell/local-date";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePlatformAdmin } from "@/lib/auth/dal";
import { describeAction } from "@/lib/insights/events";
import { count, percentText } from "@/lib/insights/mastery";
import { isUuid } from "@/lib/learn/store";
import { formatBytes } from "@/lib/library/storage";
import { createClient } from "@/lib/supabase/server";
import { listMyGrants, readAsSupport } from "@/lib/support/store";
import { SUPPORT_SECTIONS, isSupportSection, type SupportData, type SupportSection } from "@/lib/support/types";
import { ROLE_LABELS } from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Support view" };

type Props = PageProps<"/platform/agencies/[id]/support/[section]">;

export default function SupportPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Props, "params">) {
  const user = await requirePlatformAdmin();
  const { id, section } = await params;
  if (!isUuid(id) || !isSupportSection(section)) notFound();
  const [grant] = await listMyGrants(user.id, id);
  if (!grant) notFound();
  const supabase = await createClient();
  const { data: agency } = await supabase.from("agencies").select("name").eq("id", id).maybeSingle();
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/platform/agencies/${id}`} className="text-muted-foreground hover:underline">
          ← {agency?.name ?? "Agency"}
        </Link>
      </p>
      <PageHeader title={SUPPORT_SECTIONS[section]} description={agency?.name} />
      <p className="mb-6 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
        <EyeIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          You can look, not change anything, until <LocalDate value={grant.expires_at} time />. The agency&apos;s admins see what you open. They asked you to look at: {grant.reason}
        </span>
      </p>
      <nav aria-label="Parts of the agency" className="mb-6 flex flex-wrap gap-1">
        {(Object.keys(SUPPORT_SECTIONS) as SupportSection[]).map((s) => (
          // Not fetched ahead: opening one is written down.
          <Link key={s} href={`/platform/agencies/${id}/support/${s}`} prefetch={false} aria-current={s === section ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground", s === section && "bg-muted font-medium text-foreground")}>
            {SUPPORT_SECTIONS[s]}
          </Link>
        ))}
      </nav>
      <Section agencyId={id} section={section} />
    </>
  );
}

async function Section({ agencyId, section }: { agencyId: string; section: SupportSection }) {
  switch (section) {
    case "overview":
      return <Overview data={await readAsSupport(agencyId, section)} />;
    case "people":
      return <People data={await readAsSupport(agencyId, section)} />;
    case "library":
      return <Library data={await readAsSupport(agencyId, section)} />;
    case "training":
      return <Training data={await readAsSupport(agencyId, section)} />;
    case "work":
      return <Work data={await readAsSupport(agencyId, section)} />;
    case "activity":
      return <Activity data={await readAsSupport(agencyId, section)} />;
  }
}

/** A titled table, or a line saying there's nothing. */
function List<T>({ title, rows, columns }: { title: string; rows: T[]; columns: [heading: string, cell: (row: T) => React.ReactNode][] }) {
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">
        {title} ({rows.length})
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">None.</p>
      ) : (
        <div className="overflow-hidden rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                {columns.map(([heading]) => (
                  <TableHead key={heading}>{heading}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row, i) => (
                <TableRow key={i}>
                  {columns.map(([heading, cell]) => (
                    <TableCell key={heading} className="whitespace-normal">
                      {cell(row)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}

const when = (iso: string | null, time = true) => (iso ? <LocalDate value={iso} time={time} /> : "–");
const words = (s: string) => s.replaceAll("_", " ");
const State = ({ published, draft, archived }: { published: boolean; draft: boolean; archived: boolean }) => (
  <span className="flex flex-wrap gap-1">
    {archived && <Badge variant="outline">Archived</Badge>}
    {published && <Badge>Published</Badge>}
    {draft && <Badge variant="secondary">Draft</Badge>}
    {!published && !draft && "Empty"}
  </span>
);

const COUNTS: Record<string, string> = { documents: "Documents", forms: "Forms", procedures: "Procedures", policyRules: "Policy rules", statutes: "Statutes in training", cases: "Cases in training", modules: "Published modules", scenarios: "Published scenarios", assignments: "Assignments" };

function Overview({ data: { agency, counts, problems } }: { data: SupportData["overview"] }) {
  return (
    <div className="space-y-8">
      <dl className="grid gap-x-8 gap-y-2 rounded-xl border p-4 text-sm sm:grid-cols-2">
        {[
          ["State", agency.state ?? "Not set"],
          ["Jurisdiction", agency.jurisdiction ?? "Not set"],
          ["Status", words(agency.status)],
          ["FTOs build training", agency.settings.fto_builds_training || agency.settings.fto_can_publish ? "Yes" : "No"],
          ["FTOs can publish", agency.settings.fto_can_publish ? "Yes" : "No"],
          ["Tutor searches", agency.settings.tutor_scope === "whole_library" ? "The whole library" : "The training set"],
          ...Object.entries(COUNTS).map(([key, label]) => [label, String(counts[key] ?? 0)]),
        ].map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right">{value}</dd>
          </div>
        ))}
      </dl>
      <List
        title="Things that went wrong"
        rows={problems}
        columns={[
          ["What", (p) => p.what],
          ["Error", (p) => p.error || "Not recorded"],
          ["When", (p) => when(p.at)],
        ]}
      />
    </div>
  );
}

const People = ({ data }: { data: SupportData["people"] }) => (
  <List
    title="People"
    rows={data}
    columns={[
      ["Name", (p) => (
        <>
          {p.name}
          <span className="block text-xs text-muted-foreground">{p.email}</span>
        </>
      )],
      ["Role", (p) => ROLE_LABELS[p.role]],
      ["Access", (p) => (p.status === "disabled" ? "None" : p.status === "invited" ? "Invited" : "Active")],
      ["Cohort", (p) => p.cohort ?? "–"],
      ["Pairings", (p) => p.pairs],
      ["Since", (p) => when(p.activatedAt ?? p.invitedAt, false)],
    ]}
  />
);

const Library = ({ data }: { data: SupportData["library"] }) => (
  <div className="space-y-8">
    <List
      title="Documents"
      rows={data.documents}
      columns={[
        ["Title", (d) => (
          <>
            {d.title}
            <span className="block text-xs text-muted-foreground">
              {d.fileName} · {formatBytes(d.sizeBytes)}
            </span>
          </>
        )],
        ["Kind", (d) => words(d.type)],
        ["Indexed", (d) => (d.status === "ready" ? count(d.sections, "section") : words(d.status))],
        ["Error", (d) => d.error || "–"],
        ["Added", (d) => when(d.at, false)],
      ]}
    />
    <List title="Forms" rows={data.forms} columns={[["Name", (f) => f.title], ["State", (f) => <State published={f.published !== null} draft={f.draft} archived={f.archived} />], ["Version", (f) => f.published ?? "–"]]} />
    <List title="Procedures" rows={data.procedures} columns={[["Name", (p) => p.title], ["Steps", (p) => p.steps], ["State", (p) => (p.archived ? "Archived" : "In use")]]} />
    <p className="text-sm text-muted-foreground">
      Training set: {data.statutes.total} statutes, {data.statutes.verified} with verified elements, and {data.cases} cases.
    </p>
  </div>
);

const Training = ({ data }: { data: SupportData["training"] }) => (
  <div className="space-y-8">
    <List title="Lessons" rows={data.lessons} columns={[["Module", (l) => (l.moduleStatus === "published" ? l.module : `${l.module} (${l.moduleStatus})`)], ["Lesson", (l) => l.title], ["State", (l) => <State {...l} />], ["Finished by", (l) => l.finished]]} />
    <List title="Scenarios" rows={data.scenarios} columns={[["Title", (s) => s.title], ["Used for", (s) => words(s.pool)], ["State", (s) => <State {...s} />], ["Attempts", (s) => s.attempts]]} />
  </div>
);

const attemptState = (a: SupportData["work"]["attempts"][number]) => (a.status === "in_progress" ? (a.returnedAt ? "Sent back for changes" : "Working on it") : a.releasedAt ? "Approved" : a.waiting ? `Handed in, ${a.waiting} to score` : "Handed in");

const Work = ({ data }: { data: SupportData["work"] }) => (
  <div className="space-y-8">
    <List title="Assignments" rows={data.assignments} columns={[["Title", (a) => a.title], ["Trainees", (a) => a.people], ["Due", (a) => when(a.dueAt)], ["State", (a) => (a.archived ? "Archived" : "Open")]]} />
    <List
      title="Latest tries"
      rows={data.attempts}
      columns={[
        ["Trainee", (a) => a.name],
        ["Scenario", (a) => `${a.scenario}${a.practice ? " (practice)" : ""}`],
        ["State", attemptState],
        ["Score", (a) => (a.percent === null ? "–" : percentText(a.percent))],
        ["Started", (a) => when(a.startedAt)],
        ["Handed in", (a) => when(a.submittedAt)],
      ]}
    />
  </div>
);

const Activity = ({ data }: { data: SupportData["activity"] }) => (
  <List title="Latest changes" rows={data} columns={[["What", (e) => `${describeAction(e.action)}${e.about ? `: ${e.about}` : ""}`], ["Who", (e) => e.name ?? "–"], ["When", (e) => when(e.at)]]} />
);
