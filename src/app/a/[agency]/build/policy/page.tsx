import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DocumentList, type ListedDocument } from "@/components/build/document-list";
import { StepCard, StepPage } from "@/components/build/step-page";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { deleteDocument, indexDocumentNow, recordDocument } from "../../admin/library/documents/actions";
import { acceptAllPending, proposeSetup } from "../../admin/library/proposal-actions";
import { UploadAndSetUp } from "./policy-upload";

export const metadata: Metadata = { title: "Policy" };
// AI reads a manual in one request, which can take a few minutes.
export const maxDuration = 300;

export default function PolicyStepPage({ params }: PageProps<"/a/[agency]/build/policy">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content params={params} />
    </Suspense>
  );
}

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

async function Content({ params }: Pick<PageProps<"/a/[agency]/build/policy">, "params">) {
  const { agency: slug } = await params;
  const { agency } = await requireMembership(slug, ["admin"]);
  const supabase = await createClient();
  const head = { count: "exact", head: true } as const;
  const [{ data: docs }, { count: categories }, { count: objectives }, { count: procedures }, { count: rules }, { count: waiting }] = await Promise.all([
    supabase.from("standards_documents").select("id, title, ingest_status").eq("agency_id", agency.id).neq("doc_type", "report_manual").order("created_at"),
    supabase.from("categories").select("id", head).eq("agency_id", agency.id).is("archived_at", null),
    supabase.from("objectives").select("id", head).eq("agency_id", agency.id),
    supabase.from("procedures").select("id", head).eq("agency_id", agency.id),
    supabase.from("policy_rules").select("id", head).eq("agency_id", agency.id),
    supabase.from("ai_proposals").select("id", head).eq("agency_id", agency.id).eq("status", "pending"),
  ]);
  const aiReady = isAiConfigured();
  const library = `/a/${slug}/admin/library`;
  const setUp = [
    { count: categories ?? 0, words: ["category", "categories"] as const, path: "/categories" },
    { count: objectives ?? 0, words: ["objective", "objectives"] as const, path: "/objectives" },
    { count: procedures ?? 0, words: ["procedure", "procedures"] as const, path: "/procedures" },
    { count: rules ?? 0, words: ["policy rule", "policy rules"] as const, path: "/policy-rules" },
  ];

  return (
    <StepPage
      agencyId={agency.id}
      slug={slug}
      current="policy"
      description="Upload your policy manual and general orders. Everything AI writes for you is based on them, and AI reads them to set up the rest of your library."
    >
      <StepCard id="upload-title" title="Upload a Document" note={aiReady ? "After it's read, AI sets up your categories, objectives, procedures and policy rules from it. You can change anything later." : "AI isn't connected yet, so the document is kept for search, and the rest is set up by hand under More settings."}>
        <UploadAndSetUp
          agencyId={agency.id}
          docType="policy"
          label="Upload and set up"
          record={recordDocument.bind(null, slug)}
          index={indexDocumentNow.bind(null, slug)}
          ai={
            aiReady
              ? {
                  doing: "AI is setting up your library…",
                  steps: [
                    async (id: string) => {
                      "use server";
                      return proposeSetup(slug, [id]);
                    },
                    async () => {
                      "use server";
                      return acceptAllPending(slug);
                    },
                  ],
                }
              : undefined
          }
        />
      </StepCard>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <StepCard id="docs-title" title="Your Documents">
          <DocumentList documents={(docs ?? []) as ListedDocument[]} remove={deleteDocument.bind(null, slug)} empty="Nothing uploaded yet." />
        </StepCard>
        <StepCard id="setup-title" title="What AI Set Up" note="From your documents. Open one to check or change it.">
          <ul className="grid grid-cols-2 gap-2">
            {setUp.map((x) => (
              <li key={x.path}>
                <Link href={`${library}${x.path}`} className="block rounded-lg border px-3 py-2 hover:bg-accent/40">
                  <span className="block text-2xl font-semibold tabular-nums">{x.count}</span>
                  <span className="text-sm text-muted-foreground">{x.count === 1 ? x.words[0] : x.words[1]}</span>
                </Link>
              </li>
            ))}
          </ul>
          {(waiting ?? 0) > 0 && (
            <p className="rounded-lg border-l-4 border-next-fill bg-next-fill/10 px-3 py-2 text-sm">
              {n(waiting ?? 0, "suggestion needs", "suggestions need")} a look before {waiting === 1 ? "it's" : "they're"} added.{" "}
              <Link href={`${library}/suggestions`} className="font-medium underline">
                Check {waiting === 1 ? "it" : "them"}
              </Link>
            </p>
          )}
        </StepCard>
      </div>
    </StepPage>
  );
}
