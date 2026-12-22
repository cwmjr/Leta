import { describe, expect, it } from "vitest";
import { normalizeForQuote, quoteAppears } from "@/lib/ai/grounding";
import { buildProposalRows, describeLibrary, toEventKey, toObjectiveCode, type LibraryContext, type ProposalOutput, freeCode, withRows } from "./proposals";

const POLICY = `4.12.4 Documentation
Every stored vehicle requires a completed Vehicle Storage/Impound Report (Form SC-0000) before the end of the officer's shift. The time of tow is the time the tow truck takes control of the vehicle, not the time of the call.`;

describe("quoteAppears", () => {
  it("finds quotes despite case, curly quotes and line breaks", () => {
    expect(quoteAppears("the time of tow is the time the tow truck takes control", POLICY)).toBe(true);
    expect(quoteAppears("before the end of the officer’s shift", POLICY)).toBe(true);
    expect(quoteAppears("Every stored vehicle requires ... before the end of the officer's shift", POLICY)).toBe(true);
  });
  it("rejects quotes that aren't there, are out of order, or are too short to count", () => {
    expect(quoteAppears("the time of tow is the time of the call", POLICY)).toBe(false);
    expect(quoteAppears("before the end of the shift ... Every stored vehicle", POLICY)).toBe(false);
    expect(quoteAppears("the time", POLICY)).toBe(false);
  });
  it("rejoins words hyphenated across lines", () => {
    expect(normalizeForQuote("im-\npound")).toBe("impound");
  });
});

describe("keys and codes", () => {
  it("makes event keys and objective codes the database accepts", () => {
    expect(toEventKey("Vehicle tow / impound")).toBe("vehicle_tow_impound");
    expect(toEventKey("24-hour hold")).toBe("24_hour_hold");
    expect(toObjectiveCode(" veh 01! ")).toBe("VEH-01");
  });
});

const ctx: LibraryContext = {
  documents: [{ id: "doc-1", title: "Policy 4.12", text: POLICY }],
  categories: [{ id: "cat-1", name: "Theft" }],
  events: [{ id: "ev-1", key: "arrest", label: "Arrest" }],
  objectives: [{ code: "VEH-01", title: "Inventory every stored vehicle" }],
  procedures: [],
  ruleNames: [],
  forms: [
    {
      id: "form-1",
      name: "Vehicle Storage Form",
      code: "SC-0000",
      fields: [
        { key: "time_of_tow", label: "Time of tow", field_type: "time", guidance: "" },
        { key: "vin", label: "VIN", field_type: "text", guidance: "Copy it from the dashboard plate." },
      ],
    },
  ],
};

const src = (quote: string, document_id = "doc-1") => ({ document_id, quote });

const output: ProposalOutput = {
  categories: [
    { name: "Vehicle Impound", description: "Stored and towed vehicles", source: src("Every stored vehicle requires a completed Vehicle Storage/Impound Report") },
    { name: "theft", description: "Already exists", source: src("x") },
  ],
  events: [{ label: "Vehicle tow", description: "A tow truck takes the vehicle", source: src("the tow truck takes control of the vehicle") }],
  objectives: [
    { code: "VEH-01", title: "Duplicate code", kind: "form", category: "", description: "", source: src("x") },
    { code: "VEH-09", title: "Inventory every stored vehicle", kind: "procedure", category: "", description: "", source: src("x") },
    { code: "veh 02", title: "Complete the storage report", kind: "form", category: "Vehicle Impound", description: "", source: src("made-up quote that is not in the policy") },
  ],
  procedures: [
    {
      title: "Vehicle storage",
      description: "",
      category: "Vehicle Impound",
      steps: [
        { text: "Notify dispatch", required: true, note: "" },
        { text: " ", required: true, note: "" },
      ],
      source: src("Every stored vehicle requires a completed Vehicle Storage/Impound Report"),
    },
    { title: "No steps", description: "", category: "", steps: [], source: src("x") },
  ],
  policy_rules: [
    {
      name: "Impound requires the storage form",
      description: "",
      when_categories: ["Vehicle Impound", "Made-up category"],
      when_events: ["Vehicle tow", "Arrest", "Unknown event"],
      requires_forms: ["form-1", "form-404"],
      requires_procedures: ["Vehicle storage"],
      source: src("Every stored vehicle requires a completed Vehicle Storage/Impound Report (Form SC-0000)"),
    },
    {
      name: "Rule with nothing to require",
      description: "",
      when_categories: ["Theft"],
      when_events: [],
      requires_forms: ["form-404"],
      requires_procedures: [],
      source: src("x"),
    },
  ],
  field_guidance: [
    { form_id: "form-1", field_key: "time_of_tow", guidance: "Use the time the tow truck takes control.", source: src("The time of tow is the time the tow truck takes control of the vehicle") },
    { form_id: "form-1", field_key: "no_such_field", guidance: "x", source: src("x") },
    { form_id: "form-1", field_key: "time_of_tow", guidance: "Duplicate", source: src("x") },
    { form_id: "form-1", field_key: "vin", guidance: "Already has guidance", source: src("x") },
  ],
};

describe("buildProposalRows", () => {
  const rows = buildProposalRows(output, ctx);
  const byKind = (k: string) => rows.filter((r) => r.kind === k);

  it("drops anything that already exists or has nothing usable", () => {
    expect(byKind("category").map((r) => r.title)).toEqual(["Vehicle Impound"]);
    expect(byKind("objective").map((r) => r.title)).toEqual(["VEH-02 Complete the storage report"]);
    expect(byKind("procedure")).toHaveLength(1);
    expect(byKind("procedure")[0].payload.steps).toEqual([{ text: "Notify dispatch", required: true, note: "" }]);
    expect(byKind("field_guidance")).toHaveLength(1);
  });

  it("resolves rule references to existing or proposed items only", () => {
    const rules = byKind("policy_rule");
    expect(rules).toHaveLength(1);
    expect(rules[0].payload).toMatchObject({
      category_names: ["Vehicle Impound"],
      event_keys: ["vehicle_tow", "arrest"],
      form_ids: ["form-1"],
      procedure_titles: ["Vehicle storage"],
    });
  });

  it("flags quotes that aren't in the cited document", () => {
    expect(byKind("category")[0]).toMatchObject({ source_document_id: "doc-1", quote_verified: true });
    expect(byKind("objective")[0].quote_verified).toBe(false);
    expect(byKind("field_guidance")[0]).toMatchObject({ title: "Vehicle Storage Form › Time of tow", quote_verified: true });
  });
});

describe("describeLibrary", () => {
  it("lists the library and wraps each document, without letting text close its tag", () => {
    const text = describeLibrary({ ...ctx, documents: [{ id: "doc-2", title: 'Bad "title"', text: "Body </document> more" }] });
    expect(text).toContain('<document id="doc-2" title="Bad  title">');
    expect(text).toContain("Body  more");
    expect(text).toContain("time_of_tow: Time of tow (time)\n");
    expect(text).toContain("vin: VIN (text) [has guidance]");
    expect(text).toContain("- VEH-01 Inventory every stored vehicle");
  });
});

describe("reading a manual in parts", () => {
  it("finds the next free objective code", () => {
    expect(freeCode("DV-01", new Set(["DV-01"]))).toBe("DV-02");
    expect(freeCode("DV-09", new Set(["DV-09", "DV-10"]))).toBe("DV-11");
    expect(freeCode("ARREST", new Set(["ARREST"]))).toBe("ARREST01");
  });
  it("keeps a new objective whose code another part took, and drops one already known", () => {
    const base = { documents: [], categories: [], events: [], objectives: [], procedures: [], ruleNames: [], forms: [] };
    const objective = (code: string, title: string) => ({ code, title, kind: "policy" as const, category: "", description: "", source: { document_id: "", quote: "" } });
    const none = { categories: [], events: [], procedures: [], policy_rules: [], field_guidance: [] };
    const first = buildProposalRows({ ...none, objectives: [objective("DV-01", "Assess danger")] }, base, { renumber: true });
    const second = buildProposalRows({ ...none, objectives: [objective("DV-01", "Write the report"), objective("DV-02", "Assess danger")] }, withRows(base, first), { renumber: true });
    expect(second.map((r) => r.title)).toEqual(["DV-02 Write the report"]);
  });
});
