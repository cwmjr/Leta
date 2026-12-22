import type { createClient } from "@/lib/supabase/server";
import type { ProposalKind } from "./proposals";

type Db = Awaited<ReturnType<typeof createClient>>;
type FoundKind = Exclude<ProposalKind, "field_guidance">;

/**
 * What AI can take from a document, in the order it's removed: what points at other items goes before what it points
 * at, so by the time an item's turn comes, anything still using it is staying. `usedBy` is what keeps an item: work
 * made from it, and items from elsewhere. Losing it would quietly change those.
 */
const FOUND: { kind: FoundKind; table: string; words: [string, string]; usedBy: [table: string, column: string][] }[] = [
  { kind: "policy_rule", table: "policy_rules", words: ["policy rule", "policy rules"], usedBy: [] },
  { kind: "objective", table: "objectives", words: ["objective", "objectives"], usedBy: [["lesson_objectives", "objective_id"], ["scenario_objectives", "objective_id"]] },
  { kind: "procedure", table: "procedures", words: ["procedure", "procedures"], usedBy: [["policy_rule_requirements", "procedure_id"], ["lesson_sources", "procedure_id"], ["scenario_sources", "procedure_id"]] },
  { kind: "event_tag", table: "event_tags", words: ["event", "events"], usedBy: [["policy_rule_triggers", "event_tag_id"], ["scenario_events", "event_tag_id"]] },
  {
    kind: "category",
    table: "categories",
    words: ["category", "categories"],
    usedBy: [["objectives", "category_id"], ["procedures", "category_id"], ["policy_rule_triggers", "category_id"], ["modules", "category_id"], ["scenarios", "category_id"], ["assignment_categories", "category_id"]],
  },
];

/** Ids per request, so the address of a request that lists them stays short enough. */
const BATCH = 100;
const batches = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / BATCH) }, (_, i) => ids.slice(i * BATCH, (i + 1) * BATCH));

/** Which of these ids a table still points at. */
async function stillUsed(supabase: Db, agencyId: string, table: string, column: string, ids: string[]): Promise<string[]> {
  const used: string[] = [];
  for (let left of batches(ids)) {
    // A request returns at most 1,000 rows, so ask again about the ids not seen yet until none come back.
    while (left.length) {
      const { data, error } = await supabase.from(table).select(column).eq("agency_id", agencyId).in(column, left);
      if (error) throw new Error(`Couldn't check ${table}: ${error.message}`);
      const seen = new Set(((data ?? []) as unknown as Record<string, string>[]).map((r) => r[column]));
      if (!seen.size) break;
      used.push(...seen);
      left = left.filter((id) => !seen.has(id));
    }
  }
  return used;
}

export type RemovedFindings = { removed: string[]; kept: number };

/**
 * Removes what AI added to the library from a document, and its suggestions still waiting. Call it before the document
 * is deleted, since that clears the link between them. Throws if something couldn't be removed; running it again
 * picks up where it stopped.
 */
export async function removeDocumentFindings(supabase: Db, agencyId: string, documentId: string): Promise<RemovedFindings> {
  const removed: string[] = [];
  let kept = 0;
  for (const { kind, table, words, usedBy } of FOUND) {
    const { data, error } = await supabase.from("ai_proposals").select("result_id").eq("agency_id", agencyId).eq("source_document_id", documentId).eq("kind", kind).eq("status", "accepted").not("result_id", "is", null);
    if (error) throw new Error(`Couldn't load what was found: ${error.message}`);
    const ids = [...new Set((data ?? []).map((r) => r.result_id as string))];
    const inUse = new Set<string>();
    for (const [by, column] of usedBy) for (const id of await stillUsed(supabase, agencyId, by, column, ids)) inUse.add(id);
    kept += inUse.size;
    let count = 0;
    for (const batch of batches(ids.filter((id) => !inUse.has(id)))) {
      const { data: gone, error: deleteError } = await supabase.from(table).delete().eq("agency_id", agencyId).in("id", batch).select("id");
      if (deleteError) throw new Error(`Couldn't remove ${words[1]}: ${deleteError.message}`);
      // Fewer than asked for when someone deleted some by hand already.
      count += gone?.length ?? 0;
    }
    if (count) removed.push(`${count} ${words[count === 1 ? 0 : 1]}`);
  }
  const { error } = await supabase.from("ai_proposals").delete().eq("agency_id", agencyId).eq("source_document_id", documentId).eq("status", "pending");
  if (error) throw new Error(`Couldn't remove waiting suggestions: ${error.message}`);
  return { removed, kept };
}

/** "Removed with it: 2 categories and 7 objectives. Kept 1 item that…", or nothing when there was nothing. */
export function findingsNote({ removed, kept }: RemovedFindings): string {
  const list = removed.length > 1 ? `${removed.slice(0, -1).join(", ")} and ${removed.at(-1)}` : removed[0];
  return [
    list && `Removed with it: ${list}.`,
    kept > 0 && `Kept ${kept} ${kept === 1 ? "item" : "items"} still used by lessons, tests or the rest of your library.`,
  ]
    .filter(Boolean)
    .join(" ");
}
