import { describe, expect, it } from "vitest";
import { findingsNote, removeDocumentFindings } from "./document-findings";

type Row = Record<string, unknown>;

/** Just enough of the Supabase client to run against rows in memory. */
function fakeDb(tables: Record<string, Row[]>, failOn?: string) {
  const from = (table: string) => {
    const tests: ((r: Row) => boolean)[] = [];
    let deleting = false;
    const q = {
      select: () => q,
      delete: () => ((deleting = true), q),
      eq: (c: string, v: unknown) => (tests.push((r) => r[c] === v), q),
      in: (c: string, v: unknown[]) => (tests.push((r) => v.includes(r[c])), q),
      not: (c: string, _op: string, v: unknown) => (tests.push((r) => r[c] !== v), q),
      then: (done: (x: { data: Row[] | null; error: { message: string } | null }) => unknown) => {
        if (deleting && table === failOn) return done({ data: null, error: { message: "no" } });
        const hit = (tables[table] ?? []).filter((r) => tests.every((t) => t(r)));
        if (deleting) tables[table] = (tables[table] ?? []).filter((r) => !hit.includes(r));
        return done({ data: hit.slice(0, 1000), error: null });
      },
    };
    return q;
  };
  return { from } as unknown as Parameters<typeof removeDocumentFindings>[0];
}

const found = (kind: string, id: string | null, doc = "doc", status = "accepted") => ({ agency_id: "a", kind, result_id: id, source_document_id: doc, status });
const row = (id: string, more: Row = {}) => ({ agency_id: "a", id, ...more });
const ids = (rows: Row[]) => rows.map((r) => r.id);

/** A document's category, event, objective, procedure and rule, all pointing at each other, beside items from elsewhere. */
const library = (): Record<string, Row[]> => ({
  ai_proposals: [
    found("category", "c1"), found("event_tag", "e1"), found("objective", "o1"), found("procedure", "p1"), found("policy_rule", "r1"),
    found("objective", null, "doc", "pending"), found("category", "c2", "other"), found("objective", null, "other", "pending"),
  ],
  categories: [row("c1"), row("c2"), row("by-hand")],
  event_tags: [row("e1")],
  objectives: [row("o1", { category_id: "c1" }), row("o2", { category_id: "c2" })],
  procedures: [row("p1", { category_id: "c1" })],
  policy_rules: [row("r1")],
  // The database clears these with their rule.
  policy_rule_triggers: [],
  policy_rule_requirements: [],
});

describe("removing what was found in a document", () => {
  it("removes everything it added and its waiting suggestions, and nothing from elsewhere", async () => {
    const t = library();
    const result = await removeDocumentFindings(fakeDb(t), "a", "doc");
    expect(result.kept).toBe(0);
    expect([ids(t.categories), ids(t.event_tags), ids(t.objectives), ids(t.procedures), ids(t.policy_rules)]).toEqual([["c2", "by-hand"], [], ["o2"], [], []]);
    expect(t.ai_proposals.filter((p) => p.status === "pending")).toEqual([found("objective", null, "other", "pending")]);
    expect(findingsNote(result)).toBe("Removed with it: 1 policy rule, 1 objective, 1 procedure, 1 event and 1 category.");
  });

  it("keeps an objective a lesson teaches, and the category it's in", async () => {
    const t = library();
    t.lesson_objectives = Array.from({ length: 1500 }, () => ({ agency_id: "a", objective_id: "o1" }));
    const result = await removeDocumentFindings(fakeDb(t), "a", "doc");
    expect(ids(t.objectives)).toContain("o1");
    expect(ids(t.categories)).toContain("c1");
    expect(ids(t.procedures)).toEqual([]);
    expect(findingsNote(result)).toContain("Kept 2 items still used");
  });

  it("keeps a category another document's objective is in, and a procedure another rule requires", async () => {
    const t = library();
    t.objectives.push(row("o3", { category_id: "c1" }));
    t.policy_rule_requirements = [{ agency_id: "a", procedure_id: "p1" }];
    await removeDocumentFindings(fakeDb(t), "a", "doc");
    expect(ids(t.categories)).toContain("c1");
    expect(ids(t.procedures)).toEqual(["p1"]);
  });

  it("stops when something can't be removed, and finishes when run again", async () => {
    const t = library();
    await expect(removeDocumentFindings(fakeDb(t, "procedures"), "a", "doc")).rejects.toThrow("procedures");
    await removeDocumentFindings(fakeDb(t), "a", "doc");
    expect(ids(t.categories)).toEqual(["c2", "by-hand"]);
  });

  it("says nothing when nothing came from it", async () => {
    expect(findingsNote(await removeDocumentFindings(fakeDb({}), "a", "doc"))).toBe("");
  });
});
