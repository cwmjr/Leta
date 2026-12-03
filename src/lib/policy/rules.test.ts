import { describe, expect, it } from "vitest";
import { requirementsFor, ruleApplies, type RuleForMatching } from "./rules";

const rule = (over: Partial<RuleForMatching>): RuleForMatching => ({
  id: "r",
  active: true,
  categoryIds: [],
  eventTagIds: [],
  formIds: [],
  procedureIds: [],
  ...over,
});

describe("policy rules", () => {
  const dvArrest = rule({ id: "dv-arrest", categoryIds: ["dv"], eventTagIds: ["arrest"], formIds: ["lavns"], procedureIds: ["dv-proc"] });
  const dvWarrant = rule({ id: "dv-warrant", categoryIds: ["dv"], eventTagIds: ["warrant"], formIds: ["lavns"] });
  const impound = rule({ id: "impound", eventTagIds: ["impound"], formIds: ["storage"] });

  it("needs the category and every event tag", () => {
    expect(ruleApplies(dvArrest, { categoryId: "dv", eventTagIds: ["arrest", "injury"] })).toBe(true);
    expect(ruleApplies(dvArrest, { categoryId: "dv", eventTagIds: [] })).toBe(false);
    expect(ruleApplies(dvArrest, { categoryId: "theft", eventTagIds: ["arrest"] })).toBe(false);
    expect(ruleApplies(dvArrest, { categoryId: null, eventTagIds: ["arrest"] })).toBe(false);
  });

  it("applies event-only rules in any category", () => {
    expect(ruleApplies(impound, { categoryId: "dui", eventTagIds: ["impound"] })).toBe(true);
    expect(ruleApplies(impound, { categoryId: null, eventTagIds: ["impound"] })).toBe(true);
  });

  it("ignores inactive rules and rules with no triggers", () => {
    expect(ruleApplies({ ...impound, active: false }, { categoryId: null, eventTagIds: ["impound"] })).toBe(false);
    expect(ruleApplies(rule({ formIds: ["x"] }), { categoryId: "dv", eventTagIds: [] })).toBe(false);
  });

  it("collects required forms and procedures with the rules behind them", () => {
    const { forms, procedures } = requirementsFor([dvArrest, dvWarrant, impound], {
      categoryId: "dv",
      eventTagIds: ["arrest", "warrant", "impound"],
    });
    expect(Object.fromEntries(forms)).toEqual({ lavns: ["dv-arrest", "dv-warrant"], storage: ["impound"] });
    expect(Object.fromEntries(procedures)).toEqual({ "dv-proc": ["dv-arrest"] });
  });
});
