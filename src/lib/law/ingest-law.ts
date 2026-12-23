import "server-only";
import { createHash } from "node:crypto";
import { embedTexts } from "@/lib/ai/embed";
import { aiErrorMessage, isAiConfigured } from "@/lib/ai/gateway";
import { ExtractionError, READ_FAILED, extractText } from "@/lib/ingest/extract";
import { LIBRARY_BUCKET } from "@/lib/library/storage";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { formatCitation } from "./citations";
import { splitWarning } from "./law-details";
import { ownedBy, type Db, type LawOwner } from "./owner";
import { StatuteParseError, parseStatutes, type ParsedSection } from "./parse-statutes";

/** Rows per request: many when they hold only text, few when each carries an embedding. */
const TEXT_BATCH = 200;
const EMBEDDED_BATCH = 50;
/** Sections embedded per call, so a call stays well inside a request's time limit however big the book is. */
const EMBED_STEP = 500;

/** Kept on a source whose sections can be read and searched by keyword, but not all by meaning yet. */
const NOT_FINISHED = "Search by meaning isn't finished. Read the file again to finish it.";

export type LawIndexResult = {
  sections: number;
  added: number;
  changed: number;
  /** Sections the new file no longer has that an agency still trains on. */
  keptRemoved: number;
  /** Sections still to embed, with embedLawSections. */
  toEmbed: number;
  /** A few of the first ones, to see that the book was split in the right places. */
  samples: { citation: string; heading: string }[];
  /** Something about the split worth a look. */
  check: string | null;
};

type Existing = { id: string; number_key: string; body_hash: string; citation: string; heading: string; has_embedding: boolean };

const md5 = (s: string) => createHash("md5").update(s, "utf8").digest("hex");

/** What gets embedded for a section: the code, where the section sits in it, then its text. */
const embeddingInput = (title: string, s: Pick<ParsedSection, "path" | "heading" | "body"> & { citation: string }) =>
  `${[title, ...s.path].join(" › ")}\n${s.citation} ${s.heading}\n\n${s.body}`;

/**
 * Reads a code or ordinance file, splits it into sections and stores them for browsing and search.
 * Reading a newer version keeps each section's id (matched by number), so training sets and
 * verified elements carry over. Runs as the signed-in admin, so row-level security checks every write.
 *
 * This is the first of two stages: sections are saved without embeddings where they're new or changed, and are ready
 * to read, choose and find by keyword straight away. embedLawSections then adds search by meaning, a step at a time,
 * since a whole city code can be thousands of sections.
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
    const { sections, notFound } = parseStatutes(pages, { sectionExample: source.section_example });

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
    const write = async (batch: Record<string, unknown>[]) => {
      for (let i = 0; i < batch.length; i += TEXT_BATCH) {
        const { error } = await supabase.from("law_sections").upsert(batch.slice(i, i + TEXT_BATCH), { onConflict: "source_id,number_key" });
        if (error) throw new Error(`Couldn't save sections: ${error.message}`);
      }
    };
    // Unchanged sections are written without the embedding column, which keeps the one they have.
    await write(rows.filter((r) => !r.needsEmbedding).map((r) => r.row));
    await write(stale.map((r) => ({ ...r.row, embedding: null })));

    const { data: kept, error: finishError } = await supabase.rpc("finish_law_revision", { p_source_id: sourceId, p_revision: revision });
    if (finishError) throw new Error(`Couldn't clear old sections: ${finishError.message}`);

    const { error: doneError } = await supabase
      .from("law_sources")
      .update({
        ingest_status: "ready",
        // On a ready source this holds a warning, e.g. that only keyword search works.
        ingest_error: isAiConfigured() && stale.length ? NOT_FINISHED : null,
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
      toEmbed: isAiConfigured() ? stale.length : 0,
      samples: rows.slice(0, 3).map((r) => ({ citation: r.row.citation, heading: r.row.heading })),
      check: splitWarning(sections, notFound),
    };
  } catch (error) {
    const expected = error instanceof ExtractionError || error instanceof StatuteParseError;
    if (!expected) console.error("indexLawSource failed", error);
    await supabase
      .from("law_sources")
      .update({
        ingest_status: "failed",
        ingest_error: expected ? error.message : READ_FAILED,
      })
      .eq("id", sourceId);
    throw error;
  }
}

type ToEmbed = { source_id: string; revision: number; ordinal: number; number: string; number_key: string; citation: string; heading: string; path: string[]; body: string };

/**
 * Adds search by meaning to the next sections of a source that don't have it. Returns how many are left; call it until
 * none are. Stopping early loses nothing: the next call carries on. An AI problem is returned, not thrown, since the
 * law can be used without it.
 */
export async function embedLawSections(supabase: Db, owner: LawOwner, sourceId: string): Promise<{ left: number; warning: string | null }> {
  if (!isAiConfigured()) return { left: 0, warning: null };
  const { data: source } = await ownedBy(supabase.from("law_sources").select("id, title, revision").eq("id", sourceId), owner).maybeSingle();
  if (!source) throw new ExtractionError("That source no longer exists.");
  const { data, count, error } = await supabase
    .from("law_sections")
    .select("source_id, revision, ordinal, number, number_key, citation, heading, path, body", { count: "exact" })
    .eq("source_id", sourceId)
    .eq("revision", source.revision)
    .eq("has_embedding", false)
    .order("ordinal")
    .limit(EMBED_STEP);
  if (error) throw new Error(`Couldn't load sections: ${error.message}`);
  const rows = (data ?? []) as ToEmbed[];

  const note = (ingest_error: string | null) => supabase.from("law_sources").update({ ingest_error }).eq("id", sourceId).eq("revision", source.revision);
  if (rows.length) {
    let embeddings: number[][];
    try {
      ({ embeddings } = await embedTexts(owner.agency, owner.user.id, "law_indexing", rows.map((r) => embeddingInput(source.title, r))));
    } catch (e) {
      const warning = `Keyword search only. ${aiErrorMessage(e, "Search by meaning couldn't be set up.")} Read the file again once that's fixed.`;
      await note(warning);
      return { left: 0, warning };
    }
    // Someone may have started reading a newer file meanwhile: these embeddings are for the old text then.
    const { data: now } = await supabase.from("law_sources").select("revision").eq("id", sourceId).maybeSingle();
    if (now?.revision !== source.revision) return { left: 0, warning: null };
    for (let i = 0; i < rows.length; i += EMBEDDED_BATCH) {
      const batch = rows.slice(i, i + EMBEDDED_BATCH).map((r, j) => ({ ...r, embedding: JSON.stringify(embeddings[i + j]) }));
      const { error: writeError } = await supabase.from("law_sections").upsert(batch, { onConflict: "source_id,number_key" });
      if (writeError) throw new Error(`Couldn't save sections: ${writeError.message}`);
    }
  }
  const left = Math.max(0, (count ?? 0) - rows.length);
  if (left === 0) await note(null);
  return { left, warning: null };
}
