import "server-only";
import { createHash } from "node:crypto";
import { embedTexts } from "@/lib/ai/embed";
import { aiErrorMessage, isAiConfigured } from "@/lib/ai/gateway";
import { ExtractionError, extractText } from "@/lib/ingest/extract";
import { LIBRARY_BUCKET } from "@/lib/library/storage";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { formatCitation } from "./citations";
import { ownedBy, type Db, type LawOwner } from "./owner";
import { StatuteParseError, parseStatutes, type ParsedSection } from "./parse-statutes";

const WRITE_BATCH = 50;

export type LawIndexResult = {
  sections: number;
  added: number;
  changed: number;
  /** Sections the new file no longer has that an agency still trains on. */
  keptRemoved: number;
  embedded: boolean;
  warning: string | null;
};

type Existing = { id: string; number_key: string; body_hash: string; citation: string; heading: string; has_embedding: boolean };

const md5 = (s: string) => createHash("md5").update(s, "utf8").digest("hex");

/** What gets embedded for a section: the code, where the section sits in it, then its text. */
const embeddingInput = (title: string, s: ParsedSection, citation: string) =>
  `${[title, ...s.path].join(" › ")}\n${citation} ${s.heading}\n\n${s.body}`;

/**
 * Reads a code or ordinance file, splits it into sections and stores them for browsing and search.
 * Reading a newer version keeps each section's id (matched by number), so training sets and
 * verified elements carry over; only new and changed sections are embedded again. Runs as the
 * signed-in admin, so row-level security checks every write.
 */
export async function indexLawSource(supabase: Db, owner: LawOwner, sourceId: string): Promise<LawIndexResult> {
  const { data: source } = await ownedBy(
    supabase.from("law_sources").select("id, title, storage_path, mime_type, citation_prefix, section_example, revision").eq("id", sourceId),
    owner,
  ).maybeSingle();
  if (!source) throw new ExtractionError("That source no longer exists.");

  // Claims the next revision number. If someone else started reading it first, this matches no row.
  const revision = source.revision + 1;
  const { data: claimed } = await supabase
    .from("law_sources")
    .update({ ingest_status: "processing", ingest_error: null, revision })
    .eq("id", sourceId)
    .eq("revision", source.revision)
    .select("id");
  if (!claimed?.length) throw new ExtractionError("This source is already being read. Wait a minute and reload the page.");

  try {
    const { data: file, error: downloadError } = await supabase.storage.from(LIBRARY_BUCKET).download(source.storage_path);
    if (downloadError || !file) throw new Error(`Couldn't read the file from storage: ${downloadError?.message ?? "missing"}`);
    const { pages } = await extractText(new Uint8Array(await file.arrayBuffer()), source.mime_type);
    const { sections } = parseStatutes(pages, { sectionExample: source.section_example });

    const existing = await fetchAll<Existing>((from, to) =>
      supabase
        .from("law_sections")
        .select("id, number_key, body_hash, citation, heading, has_embedding")
        .eq("source_id", sourceId)
        .order("id")
        .range(from, to),
    );
    const before = new Map(existing.map((s) => [s.number_key, s]));
    const rows = sections.map((s) => {
      const citation = formatCitation(source.citation_prefix, s.number);
      const old = before.get(s.numberKey);
      const sameText = old?.body_hash === md5(s.body) && old.citation === citation && old.heading === s.heading;
      return {
        parsed: s,
        isNew: !old,
        textChanged: !!old && old.body_hash !== md5(s.body),
        needsEmbedding: !sameText || !old?.has_embedding,
        row: {
          source_id: sourceId,
          revision,
          ordinal: s.ordinal,
          number: s.number,
          number_key: s.numberKey,
          citation,
          heading: s.heading,
          path: s.path,
          body: s.body,
          removed_at: null,
        },
      };
    });

    const stale = rows.filter((r) => r.needsEmbedding);
    let embeddings: number[][] | null = null;
    let warning: string | null = null;
    if (isAiConfigured()) {
      try {
        const values = stale.map((r) => embeddingInput(source.title, r.parsed, r.row.citation));
        ({ embeddings } = await embedTexts(owner.agency, owner.user.id, "law_indexing", values));
      } catch (error) {
        warning = `Keyword search only. ${aiErrorMessage(error, "Search by meaning couldn't be set up.")} Read the file again once that's fixed.`;
      }
    }

    const write = async (batch: Record<string, unknown>[]) => {
      for (let i = 0; i < batch.length; i += WRITE_BATCH) {
        const { error } = await supabase
          .from("law_sections")
          .upsert(batch.slice(i, i + WRITE_BATCH), { onConflict: "source_id,number_key" });
        if (error) throw new Error(`Couldn't save sections: ${error.message}`);
      }
    };
    // Unchanged sections are written without the embedding column, which keeps the one they have.
    await write(rows.filter((r) => !r.needsEmbedding).map((r) => r.row));
    await write(stale.map((r, i) => ({ ...r.row, embedding: embeddings ? JSON.stringify(embeddings[i]) : null })));

    const { data: kept, error: finishError } = await supabase.rpc("finish_law_revision", { p_source_id: sourceId, p_revision: revision });
    if (finishError) throw new Error(`Couldn't clear old sections: ${finishError.message}`);

    const { error: doneError } = await supabase
      .from("law_sources")
      .update({
        ingest_status: "ready",
        // On a ready source this holds a warning, e.g. that only keyword search works.
        ingest_error: warning,
        section_count: sections.length,
        char_count: sections.reduce((n, s) => n + s.body.length, 0),
        ingested_at: new Date().toISOString(),
      })
      .eq("id", sourceId);
    if (doneError) throw new Error(`Couldn't finish: ${doneError.message}`);
    return {
      sections: sections.length,
      added: rows.filter((r) => r.isNew).length,
      changed: rows.filter((r) => r.textChanged).length,
      keptRemoved: Number(kept ?? 0),
      embedded: isAiConfigured() && warning === null,
      warning,
    };
  } catch (error) {
    const expected = error instanceof ExtractionError || error instanceof StatuteParseError;
    if (!expected) console.error("indexLawSource failed", error);
    await supabase
      .from("law_sources")
      .update({
        ingest_status: "failed",
        ingest_error: expected ? error.message : "Reading the file failed. Try again, and if it keeps failing, upload it again.",
      })
      .eq("id", sourceId);
    throw error;
  }
}
