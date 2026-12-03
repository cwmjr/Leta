import type { Metadata } from "next";
import Link from "next/link";
import {
  BookMarkedIcon,
  ClipboardListIcon,
  FileTextIcon,
  FolderTreeIcon,
  GavelIcon,
  ListChecksIcon,
  ListPlusIcon,
  NotebookPenIcon,
  ScaleIcon,
  SparklesIcon,
  TargetIcon,
  VideoIcon,
  type LucideIcon,
} from "lucide-react";
import { PageHeader } from "@/components/shell/empty-state";
import { requireMembership } from "@/lib/tenant/guards";
import { createClient } from "@/lib/supabase/server";
import { listCases, listLawSources } from "@/lib/law/queries";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/shell/page-skeleton";

export const metadata: Metadata = { title: "Library" };

export default function LibraryOverview({ params }: PageProps<"/a/[agency]/admin/library">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LibraryOverviewContent params={params} />
    </Suspense>
  );
}

async function LibraryOverviewContent({ params }: Pick<PageProps<"/a/[agency]/admin/library">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();

  const count = async (table: string) => {
    const { count } = await supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("agency_id", agency.id);
    return count ?? 0;
  };
  const [forms, documents, procedures, reportTypes, footage, rules, categories, objectives, trainingStatutes, trainingCases, sources, cases, { count: pendingProposals }] = await Promise.all([
    count("department_forms"),
    count("standards_documents"),
    count("procedures"),
    count("report_types"),
    count("video_assets"),
    count("policy_rules"),
    count("categories"),
    count("objectives"),
    count("agency_training_statutes"),
    count("agency_training_cases"),
    listLawSources(agency),
    listCases(agency),
    supabase
      .from("ai_proposals")
      .select("id", { count: "exact", head: true })
      .eq("agency_id", agency.id)
      .eq("status", "pending"),
  ]);

  const base = `/a/${slug}/admin/library`;
  const cards: { href: string; icon: LucideIcon; title: string; count: number; text: string }[] = [
    { href: `${base}/forms`, icon: ClipboardListIcon, title: "Forms", count: forms, text: "Upload your blank forms and turn them into fillable copies trainees are graded on." },
    { href: `${base}/documents`, icon: FileTextIcon, title: "Documents", count: documents, text: "Your report manual, policies and procedures. Lessons, scenarios and audits are grounded in them." },
    { href: `${base}/procedures`, icon: ListChecksIcon, title: "Procedures", count: procedures, text: "Step-by-step procedures trainees learn and are tested on." },
    { href: `${base}/report-types`, icon: NotebookPenIcon, title: "Report types", count: reportTypes, text: "The reports your officers write, with their sections and what each is graded on." },
    { href: `${base}/footage`, icon: VideoIcon, title: "Footage", count: footage, text: "Your own training videos for scenarios, with a record of who watched them." },
    { href: `${base}/policy-rules`, icon: ScaleIcon, title: "Policy rules", count: rules, text: "Which forms and procedures a situation requires, e.g. a DV arrest requires the LAVNS form." },
    { href: `${base}/categories`, icon: FolderTreeIcon, title: "Categories & events", count: categories, text: "Domestic Violence, Theft, DUI… and events like arrest or impound that trigger policy." },
    { href: `${base}/objectives`, icon: TargetIcon, title: "Objectives", count: objectives, text: "What trainees must be able to do. Lessons teach them; scenarios test them." },
    {
      href: `${base}/law`,
      icon: BookMarkedIcon,
      title: "Law",
      count: sources.length,
      text: "State codes from the shared library, plus your own ordinances. Choose the sections you train on.",
    },
    { href: `${base}/cases`, icon: GavelIcon, title: "Cases", count: cases.length, text: "Court decisions that control stops, searches, force and arrests." },
    {
      href: `${base}/training-set`,
      icon: ListPlusIcon,
      title: "Training set",
      count: trainingStatutes + trainingCases,
      text: "The statutes and cases your lessons, scenarios and tutor use, with the elements trainees must know.",
    },
    {
      href: `${base}/ai-setup`,
      icon: SparklesIcon,
      title: "AI setup",
      count: pendingProposals ?? 0,
      text: "AI reads your documents and proposes categories, procedures, rules and form guidance for you to accept. The count is proposals waiting for review.",
    },
  ];

  return (
    <>
      <PageHeader
        title="Library"
        description="Your agency's standards and the law you train on. What you add here is private to your agency."
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <Link
            key={c.href}
            href={c.href}
            className="group flex flex-col gap-2 rounded-xl border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-muted/40"
          >
            <div className="flex items-center gap-2">
              <c.icon className="size-4 text-primary" aria-hidden />
              <span className="font-medium">{c.title}</span>
              <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                {c.count}
              </span>
            </div>
            <p className="text-sm text-muted-foreground">{c.text}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
