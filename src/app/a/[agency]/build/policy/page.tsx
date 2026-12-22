import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DocumentList, LISTED_DOCUMENT, type ListedDocument } from "@/components/build/document-list";
import { StepCard, StepPage } from "@/components/build/step-page";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { isAiConfigured } from "@/lib/ai/gateway";
import { createClient } from "@/lib/supabase/server";
import { requireMembership } from "@/lib/tenant/guards";
import { deleteDocument, indexDocumentNow, recordDocument, updateDocument } from "../../admin/library/documents/actions";
import { acceptAllPending, proposeSetup } from "../../admin/library/proposal-actions";
import { loadRules } from "../../admin/library/policy-rules/rules";
import { UploadAndSetUp } from "./policy-upload";
import { WhatWeFound, type Found } from "./what-we-found";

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
  const [{ data: docs }, { data: categories }, { data: objectives }, { data: procedures }, { rows: rules, options }, { count: waiting }] = await Promise.all([
    supabase.from("standards_documents").select(LISTED_DOCUMENT).eq("agency_id", agency.id).neq("doc_type", "report_manual").order("created_at"),
    supabase.from("categories").select("id, name, description").eq("agency_id", agency.id).is("archived_at", null).order("sort_order").order("name"),
    supabase.from("objectives").select("id, agency_id, category_id, code, title, description, kind, sort_order, archived_at").eq("agency_id", agency.id).order("code"),
    supabase.from("procedures").select("id, title, steps, category_id").eq("agency_id", agency.id).order("title"),
    loadRules(agency.id),
    supabase.from("ai_proposals").select("id", { count: "exact", head: true }).eq("agency_id", agency.id).eq("status", "pending"),
  ]);
  const aiReady = isAiConfigured();
  const library = `/a/${slug}/admin/library`;
  const found = { categories: categories ?? [], objectives: objectives ?? [], procedures: procedures ?? [], rules, options } as Found;

  return (
    <StepPage
      agencyId={agency.id}
      slug={slug}
      current="policy"
      description="Upload your policy manual and general orders. Everything AI writes for you is based on them, and AI reads them to set up the rest of your library."
    >
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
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
        <div className="space-y-6">
          <StepCard id="docs-title" title="Your Documents">
            <DocumentList documents={(docs ?? []) as ListedDocument[]} edit={updateDocument.bind(null, slug)} remove={deleteDocument.bind(null, slug)} removing="What we found in it is removed too, except what your lessons, tests or the rest of your library use. This can't be undone." empty="Nothing uploaded yet." />
          </StepCard>
          <StepCard id="setup-title" title="What We Found" note="From your documents. Open one to check or change it.">
            <WhatWeFound slug={slug} found={found} />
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
      </div>
    </StepPage>
  );
}
