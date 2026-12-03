import "server-only";
import { embed, embedMany } from "ai";
import type { createClient } from "@/lib/supabase/server";
import { aiErrorMessage, gatewayOptions, isAiConfigured } from "@/lib/ai/gateway";
import { EMBEDDING_DIMENSIONS, MODELS, estimateCostUsd, roughTokens } from "@/lib/ai/models";
import { assertWithinBudget, recordUsage } from "@/lib/ai/usage";
import { LIBRARY_BUCKET } from "@/lib/library/storage";
import { chunkDocument, type DocumentChunk } from "./chunk";
import { ExtractionError, extractText } from "./extract";

type Db = Awaited<ReturnType<typeof createClient>>;
type AgencyRef = { id: string; ai_monthly_budget_usd: number };

const INSERT_BATCH = 50;

/** The text that gets embedded for a chunk: where it sits in the document, then the text. */
const embeddingInput = (title: string, c: Pick<DocumentChunk, "heading" | "content">) =>
  `${title}${c.heading ? ` › ${c.heading}` : ""}\n\n${c.content}`;

export type IndexResult = { chunks: number; pages: number | null; embedded: boolean; costUsd: number; warning: string | null };

/**
 * Reads a document from storage, splits it into sections and stores them with embeddings for
 * search. Runs as the signed-in admin, so row-level security checks every write. Without AI
 * credentials, or when the AI call fails, the sections are stored without embeddings (keyword
 * search still works) and the result carries a warning.
 */
export async function indexDocument(supabase: Db, agency: AgencyRef, userId: string, documentId: string): Promise<IndexResult> {
  const { data: doc } = await supabase
    .from("standards_documents")
    .select("id, title, storage_path, mime_type")
    .eq("id", documentId)
    .eq("agency_id", agency.id)
    .maybeSingle();
  if (!doc) throw new ExtractionError("That document no longer exists.");

  await supabase
    .from("standards_documents")
    .update({ ingest_status: "processing", ingest_error: null })
    .eq("id", documentId);

  try {
    const { data: file, error: downloadError } = await supabase.storage.from(LIBRARY_BUCKET).download(doc.storage_path);
    if (downloadError || !file) throw new Error(`Couldn't read the file from storage: ${downloadError?.message ?? "missing"}`);
    const { pages, pageCount } = await extractText(new Uint8Array(await file.arrayBuffer()), doc.mime_type);
    const chunks = chunkDocument(pages);
    if (chunks.length === 0) throw new ExtractionError("This document has no text to read.");

    let embeddings: number[][] | null = null;
    let costUsd = 0;
    let warning: string | null = null;
    if (isAiConfigured()) {
      const values = chunks.map((c) => embeddingInput(doc.title, c));
      const estimate = estimateCostUsd(MODELS.embedding, { inputTokens: values.reduce((n, v) => n + roughTokens(v), 0) });
      try {
        await assertWithinBudget(agency, estimate);
        const result = await embedMany({
          model: MODELS.embedding,
          values,
          maxParallelCalls: 4,
          providerOptions: gatewayOptions({ userId, agencyId: agency.id, feature: "document_indexing" }),
        });
        costUsd = await recordUsage({
          agencyId: agency.id,
          userId,
          feature: "document_indexing",
          model: MODELS.embedding,
          inputTokens: result.usage.tokens,
        });
        if (result.embeddings.some((e) => e.length !== EMBEDDING_DIMENSIONS)) {
          throw new Error(`Embeddings came back with ${result.embeddings[0]?.length} dimensions, expected ${EMBEDDING_DIMENSIONS}.`);
        }
        embeddings = result.embeddings;
      } catch (error) {
        // Keyword search works without embeddings, so an AI problem (budget, credits, gateway
        // outage) shouldn't keep the document out of search. Re-indexing later adds them.
        warning = `Keyword search only. ${aiErrorMessage(error, "Search by meaning couldn't be set up.")} Re-index once that's fixed.`;
      }
    }

    // Replace the previous sections. Not one transaction, but the status stays "processing" until
    // every batch is in, and a failure marks the document failed so it gets indexed again.
    const { error: deleteError } = await supabase.from("standards_chunks").delete().eq("document_id", documentId);
    if (deleteError) throw new Error(`Couldn't clear old sections: ${deleteError.message}`);
    for (let i = 0; i < chunks.length; i += INSERT_BATCH) {
      const rows = chunks.slice(i, i + INSERT_BATCH).map((c, j) => ({
        agency_id: agency.id,
        document_id: documentId,
        ordinal: c.ordinal,
        heading: c.heading,
        content: c.content,
        page_from: c.pageFrom,
        page_to: c.pageTo,
        token_count: c.tokenCount,
        embedding: embeddings ? JSON.stringify(embeddings[i + j]) : null,
      }));
      const { error } = await supabase.from("standards_chunks").insert(rows);
      if (error) throw new Error(`Couldn't save sections: ${error.message}`);
    }

    await supabase
      .from("standards_documents")
      .update({
        ingest_status: "ready",
        // On a ready document this holds a warning, e.g. that only keyword search works.
        ingest_error: warning,
        page_count: pageCount,
        chunk_count: chunks.length,
        char_count: chunks.reduce((n, c) => n + c.content.length, 0),
        ingested_at: new Date().toISOString(),
      })
      .eq("id", documentId);
    return { chunks: chunks.length, pages: pageCount, embedded: embeddings !== null, costUsd, warning };
  } catch (error) {
    const message =
      error instanceof ExtractionError ? error.message : "Indexing failed. Try again, and if it keeps failing, re-upload the file.";
    if (!(error instanceof ExtractionError)) console.error("indexDocument failed", error);
    await supabase.from("standards_documents").update({ ingest_status: "failed", ingest_error: message }).eq("id", documentId);
    throw error;
  }
}

export type SearchHit = {
  id: string;
  document_id: string;
  document_title: string;
  heading: string;
  content: string;
  page_from: number | null;
  page_to: number | null;
  score: number;
};

/**
 * Searches an agency's indexed documents by meaning and keywords. Falls back to keywords alone
 * when AI isn't configured or the budget is used up.
 */
export async function searchDocuments(
  supabase: Db,
  agency: AgencyRef,
  userId: string,
  query: string,
  opts: { count?: number; documentIds?: string[] } = {},
): Promise<{ hits: SearchHit[]; semantic: boolean }> {
  let queryEmbedding: number[] | null = null;
  if (isAiConfigured()) {
    try {
      await assertWithinBudget(agency, estimateCostUsd(MODELS.embedding, { inputTokens: roughTokens(query) }));
      const result = await embed({
        model: MODELS.embedding,
        value: query,
        providerOptions: gatewayOptions({ userId, agencyId: agency.id, feature: "document_search" }),
      });
      queryEmbedding = result.embedding;
      await recordUsage({
        agencyId: agency.id,
        userId,
        feature: "document_search",
        model: MODELS.embedding,
        inputTokens: result.usage.tokens,
      });
    } catch (error) {
      console.error("Search embedding failed; using keywords only", error);
    }
  }
  const { data, error } = await supabase.rpc("match_standards_chunks", {
    p_agency_id: agency.id,
    p_query: query,
    p_query_embedding: queryEmbedding ? JSON.stringify(queryEmbedding) : null,
    p_match_count: opts.count ?? 8,
    p_document_ids: opts.documentIds ?? null,
  });
  if (error) throw new Error(`Search failed: ${error.message}`);
  return { hits: (data ?? []) as SearchHit[], semantic: queryEmbedding !== null };
}
