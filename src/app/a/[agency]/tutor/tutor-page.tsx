import type { UIMessage } from "ai";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MessagesSquareIcon } from "lucide-react";
import { closedBook } from "@/components/scenario/closed-book";
import { EmptyState, PageHeader } from "@/components/shell/empty-state";
import { isAiConfigured } from "@/lib/ai/gateway";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { deleteThread } from "./actions";
import { TutorChat, type TutorThread } from "./tutor-chat";

const header = (
  <PageHeader title="Tutor" description="Answers from your agency's law, cases and policy, with the passages they come from." />
);
const backTo = (slug: string) => (
  <Link href={`/a/${slug}/law`} className="mb-2 inline-block text-sm text-muted-foreground hover:underline">
    ← Law
  </Link>
);

/** Example questions drawn from what this agency trains on. */
async function starterQuestions(agencyId: string): Promise<{ questions: string[]; hasSources: boolean }> {
  const supabase = await createClient();
  const [statutes, cases, documents] = await Promise.all([
    // Statutes with verified elements make the best questions; definitions sections have none.
    supabase
      .from("agency_training_statutes")
      .select("elements, section:law_sections!inner(citation, heading)")
      .eq("agency_id", agencyId)
      .order("elements_verified_at", { nullsFirst: false })
      .limit(10),
    supabase.from("agency_training_cases").select("caseLaw:case_law!inner(name)").eq("agency_id", agencyId).limit(1),
    supabase.from("standards_documents").select("title").eq("agency_id", agencyId).eq("ingest_status", "ready").limit(1),
  ]);
  const rows = (statutes.data ?? []) as unknown as { elements: unknown[]; section: { citation: string; heading: string } }[];
  const withElements = rows.filter((r) => r.elements.length > 0);
  const sections = withElements.length ? withElements : rows;
  const caseRows = (cases.data ?? []) as unknown as { caseLaw: { name: string } }[];
  const questions = [
    ...sections.slice(0, 1).map((s) => `What do I have to show for ${s.section.citation}${s.section.heading ? ` (${s.section.heading})` : ""}?`),
    ...caseRows.map((c) => `What does ${c.caseLaw.name} require me to explain in my report?`),
    ...(documents.data?.length ? ["What does our policy say a report narrative has to include?"] : []),
    ...sections.slice(1, 2).map((s) => `Quiz me on ${s.section.citation}${s.section.heading ? ` (${s.section.heading})` : ""}.`),
  ];
  return { questions, hasSources: sections.length + caseRows.length + (documents.data?.length ?? 0) > 0 };
}

/** The tutor, with a saved conversation (threadId) or a new one. */
export async function TutorPage({ slug, threadId, question }: { slug: string; threadId?: string; /** Asked on the Law page. */ question?: string }) {
  const { agency, membership, user } = await requireMembership(slug);
  const closed = await closedBook(slug, agency.id, user.id, "tutor");
  if (closed) return closed;
  const supabase = await createClient();

  const { data: threads } = await supabase.from("tutor_threads").select("id, title").eq("agency_id", agency.id).order("updated_at", { ascending: false }).limit(50);
  let messages: UIMessage[] = [];
  if (threadId) {
    const { data: rows, error } = await supabase.from("tutor_messages").select("id, role, parts").eq("thread_id", threadId).eq("agency_id", agency.id).order("seq", { ascending: false }).limit(200);
    if (error || !rows?.length) notFound();
    messages = (rows as unknown as UIMessage[]).reverse();
  }
  const { questions, hasSources } = await starterQuestions(agency.id);

  if (!isAiConfigured() && !messages.length) {
    return (
      <>
        {header}
        <EmptyState icon={MessagesSquareIcon} title="The tutor isn't connected yet">
          Your platform administrator needs to connect AI Gateway first.
        </EmptyState>
      </>
    );
  }
  if (!hasSources && !messages.length) {
    return (
      <>
        {header}
        <EmptyState icon={MessagesSquareIcon} title="The tutor has nothing to look up yet">
          {membership.role === "admin" ? (
            <>
              Choose statutes and cases for your{" "}
              <Link className="underline" href={`/a/${slug}/admin/library/training-set`}>
                training set
              </Link>
              , or upload your policy on the{" "}
              <Link className="underline" href={`/a/${slug}/admin/library/documents`}>
                Documents
              </Link>{" "}
              page.
            </>
          ) : (
            "Your agency hasn't added its law and policy yet. Ask your agency's admin."
          )}
        </EmptyState>
      </>
    );
  }

  return (
    <>
      {backTo(slug)}
      {header}
      <TutorChat key={threadId ?? "new"} question={threadId ? undefined : question} slug={slug} threadId={threadId} initialMessages={messages} threads={(threads ?? []) as TutorThread[]} starters={questions} remove={deleteThread.bind(null, slug)} />
    </>
  );
}
