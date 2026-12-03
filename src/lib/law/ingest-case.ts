import "server-only";
import { embedTexts } from "@/lib/ai/embed";
import { aiErrorMessage, isAiConfigured } from "@/lib/ai/gateway";
import { roughTokens } from "@/lib/ai/models";
import { chunkDocument } from "@/lib/ingest/chunk";
import { ExtractionError, extractText } from "@/lib/ingest/extract";
import { LIBRARY_BUCKET } from "@/lib/library/storage";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { ownedBy, type Db, type LawOwner } from "./owner";
import { caseCitation, type CaseLaw } from "./types";

const INSERT_BATCH = 50;

const CASE_FIELDS = "id, name, citation, court, decided_on, topics, summary, holding, rules, storage_path, mime_type";
type CaseRow = Pick<CaseLaw, "id" | "name" | "citation" | "court" | "decided_on" | "topics" | "summary" | "holding" | "rules"> & {
  storage_path: string | null;
  mime_type: string | null;
};

async function loadCase(supabase: Db, owner: LawOwner, caseId: string): Promise<CaseRow> {
  const { data } = await ownedBy(supabase.from("case_law").select(CASE_FIELDS).eq("id", caseId), owner).maybeSingle();
  if (!data) throw new ExtractionError("That case no longer exists.");
  return data as CaseRow;
}

/** The case in brief, searched alongside the opinion so its name, topics and holding can be found. */
function summaryText(c: CaseRow): string {
  return [
    `${c.name}${caseCitation(c) ? `, ${caseCitation(c)}` : ""}`,
    c.court,
    c.topics.length ? `Topics: ${c.topics.join(", ")}` : "",
    c.holding ? `Holding: ${c.holding}` : "",
    c.summary,
    ...c.rules.map((r) => `- ${r.text}`),
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 19_000);
}

/** Embeds texts for a case, or returns a warning: keyword search works without embeddings. */
async function embedForCase(owner: LawOwner, values: string[]): Promise<{ embeddings: number[][] | null; warning: string | null }> {
  if (!isAiConfigured()) return { embeddings: null, warning: null };
  try {
    const { embeddings } = await embedTexts(owner.agency, owner.user.id, "case_indexing", values);
    return { embeddings, warning: null };
  } catch (error) {
    return {
      embeddings: null,
      warning: `Keyword search only. ${aiErrorMessage(error, "Search by meaning couldn't be set up.")} Read the opinion again once that's fixed.`,
    };
  }
}

/** Rewrites the searchable summary after the case's name, holding or rules change. */
export async function refreshCaseSummary(supabase: Db, owner: LawOwner, caseId: string) {
  const c = await loadCase(supabase, owner, caseId);
  const content = summaryText(c);
  const { embeddings } = await embedForCase(owner, [content]);
  const { error } = await supabase.from("case_law_chunks").upsert(
    {
      case_id: caseId,
      kind: "summary",
      ordinal: 0,
      heading: c.name.slice(0, 500),
      content,
      token_count: roughTokens(content),
      embedding: embeddings ? JSON.stringify(embeddings[0]) : null,
    },
    { onConflict: "case_id,kind,ordinal" },
  );
  if (error) throw new Error(`Couldn't save the case's search entry: ${error.message}`);
}

export type CaseIndexResult = { passages: number; embedded: boolean; warning: string | null };

/** Reads a case's opinion from storage and stores it in passages for search and for the AI to quote. */
export async function indexCase(supabase: Db, owner: LawOwner, caseId: string): Promise<CaseIndexResult> {
  const c = await loadCase(supabase, owner, caseId);
  await supabase.from("case_law").update({ ingest_status: "processing", ingest_error: null }).eq("id", caseId);
  try {
    if (!c.storage_path || !c.mime_type) throw new ExtractionError("This case has no opinion file to read.");
    const { data: file, error: downloadError } = await supabase.storage.from(LIBRARY_BUCKET).download(c.storage_path);
    if (downloadError || !file) throw new Error(`Couldn't read the file from storage: ${downloadError?.message ?? "missing"}`);
    const { pages } = await extractText(new Uint8Array(await file.arrayBuffer()), c.mime_type);
    const chunks = chunkDocument(pages);
    if (chunks.length === 0) throw new ExtractionError("This opinion has no text to read.");

    const label = `${c.name} ${caseCitation(c)}`.trim();
    const { embeddings, warning } = await embedForCase(owner, chunks.map((x) => `${label}${x.heading ? ` › ${x.heading}` : ""}\n\n${x.content}`));

    const { error: deleteError } = await supabase.from("case_law_chunks").delete().eq("case_id", caseId).eq("kind", "opinion");
    if (deleteError) throw new Error(`Couldn't clear old passages: ${deleteError.message}`);
    for (let i = 0; i < chunks.length; i += INSERT_BATCH) {
      const { error } = await supabase.from("case_law_chunks").insert(
        chunks.slice(i, i + INSERT_BATCH).map((x, j) => ({
          case_id: caseId,
          kind: "opinion",
          ordinal: x.ordinal,
          heading: x.heading,
          content: x.content,
          token_count: x.tokenCount,
          embedding: embeddings ? JSON.stringify(embeddings[i + j]) : null,
        })),
      );
      if (error) throw new Error(`Couldn't save passages: ${error.message}`);
    }
    await refreshCaseSummary(supabase, owner, caseId);

    const { error: doneError } = await supabase
      .from("case_law")
      .update({
        ingest_status: "ready",
        ingest_error: warning,
        chunk_count: chunks.length,
        char_count: chunks.reduce((n, x) => n + x.content.length, 0),
        ingested_at: new Date().toISOString(),
      })
      .eq("id", caseId);
    if (doneError) throw new Error(`Couldn't finish: ${doneError.message}`);
    return { passages: chunks.length, embedded: embeddings !== null, warning };
  } catch (error) {
    const expected = error instanceof ExtractionError;
    if (!expected) console.error("indexCase failed", error);
    await supabase
      .from("case_law")
      .update({
        ingest_status: "failed",
        ingest_error: expected ? error.message : "Reading the opinion failed. Try again, and if it keeps failing, upload it again.",
      })
      .eq("id", caseId);
    throw error;
  }
}

/** The opinion's full text, rebuilt from its passages. */
export async function loadOpinionText(supabase: Db, caseId: string): Promise<string> {
  const chunks = await fetchAll<{ content: string }>((from, to) =>
    supabase.from("case_law_chunks").select("content").eq("case_id", caseId).eq("kind", "opinion").order("ordinal").range(from, to),
  );
  return chunks.map((c) => c.content).join("\n\n");
}
