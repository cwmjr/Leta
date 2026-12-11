import { describe, expect, it } from "vitest";
import { buildSteps, readyToAssign, type BuildCounts } from "./steps";

const none: BuildCounts = { policyDocs: 0, categories: 0, objectives: 0, procedures: 0, rules: 0, statutes: 0, cases: 0, reportManuals: 0, reportTypes: 0, videos: 0, forms: 0, modules: 0, publishedModules: 0, tests: 0, publishedTests: 0 };
const states = (c: Partial<BuildCounts>) => buildSteps({ ...none, ...c }).map((s) => `${s.key}:${s.state}`);

describe("buildSteps", () => {
  it("starts with policy, and leaves footage and forms optional", () => {
    expect(states({})).toEqual(["policy:next", "laws:later", "standards:later", "materials:optional", "training:later"]);
  });

  it("makes the first required step not done the next one, whatever was done after it", () => {
    expect(states({ policyDocs: 1, reportManuals: 1 })).toEqual(["policy:done", "laws:next", "standards:done", "materials:optional", "training:later"]);
    expect(states({ policyDocs: 1, statutes: 3, reportTypes: 2, videos: 1 })).toEqual(["policy:done", "laws:done", "standards:done", "materials:done", "training:next"]);
  });

  it("counts lessons and tests done once both have something published", () => {
    const base = { policyDocs: 1, statutes: 1, reportTypes: 1 };
    expect(readyToAssign(buildSteps({ ...none, ...base, modules: 2, publishedModules: 1, tests: 1 }))).toBe(false);
    expect(readyToAssign(buildSteps({ ...none, ...base, modules: 2, publishedModules: 1, tests: 1, publishedTests: 1 }))).toBe(true);
  });

  it("says what's there in words", () => {
    const [policy, laws, standards, materials, training] = buildSteps({ ...none, policyDocs: 2, categories: 6, objectives: 22, rules: 1, statutes: 14, cases: 3, reportManuals: 1, reportTypes: 3, forms: 1, modules: 2, publishedModules: 1, tests: 1 });
    expect(policy.summary).toBe("2 documents · 6 categories, 22 objectives, 1 policy rule");
    expect(laws.summary).toBe("14 statutes, 3 cases");
    expect(standards.summary).toBe("1 manual, 3 report types");
    expect(materials.summary).toBe("1 form");
    expect(training.summary).toBe("2 topics (1 published), 1 test");
    expect(buildSteps(none)[0].summary).toBeNull();
  });
});
