import { describe, expect, it } from "vitest";
import { emptyBlock, type Block } from "./blocks";
import { allowed, leftToAi, mergeRecipes, missingParts, planningRules, readGaps, readRecipe, recipeInput, tasksFor, withRecipe, withoutPicks, withoutRecipe, writingRules, type Recipe } from "./recipe";

const tow: Recipe = {
  parts: ["law", "policy", "scenario", "report"],
  only: { law: ["O.C.G.A. § 40-6-48 Driving on roadways laned for traffic"], policy: ["Policy Manual: 4.12 Vehicle Storage", "Vehicle inventory"] },
  report: "Incident report",
};
const statutes = [
  { citation: "O.C.G.A. § 40-6-48", heading: "Driving on roadways laned for traffic" },
  { citation: "O.C.G.A. § 40-6-48.1", heading: "Commercial vehicles in lanes" },
];
const names = (s: (typeof statutes)[number]) => [`${s.citation} ${s.heading}`, s.citation];

describe("a plan that says what goes in", () => {
  it("says it in words at the top, and reads back the same", () => {
    const brief = withRecipe(tow, "Teach the reasons to tow, then have them write it up.");
    expect(brief).toBe(
      [
        "Goes in: Law; Policy; Scenario; Report writing",
        "Leave out: Case law; Forms",
        "Statutes to use: O.C.G.A. § 40-6-48 Driving on roadways laned for traffic",
        "Policy to use: Policy Manual: 4.12 Vehicle Storage; Vehicle inventory",
        "Report to write: Incident report",
        "",
        "Teach the reasons to tow, then have them write it up.",
      ].join("\n"),
    );
    expect(readRecipe(brief)).toEqual(tow);
    expect(withoutRecipe(brief)).toBe("Teach the reasons to tow, then have them write it up.");
  });

  it("takes changes a person makes to those lines", () => {
    const changed = withRecipe(tow, "Teach it.").replace("Law; Policy; Scenario; Report writing", "law, case law, policy").replace("; Vehicle inventory", "");
    expect(readRecipe(changed)).toMatchObject({ parts: ["law", "cases", "policy"], only: { policy: ["Policy Manual: 4.12 Vehicle Storage"] }, report: null });
  });

  it("says nothing about plans made without it", () => {
    for (const plain of ["", "Teach impounds. Goes into detail on inventory.", "Goes in: everything"]) {
      expect(readRecipe(plain)).toBeNull();
      expect(writingRules(plain)).toBeNull();
      expect(withoutPicks(plain)).toBe(plain);
    }
  });

  it("fits the database, however much was chosen", () => {
    const long = Array.from({ length: 6 }, (_, i) => `${i} ${"x".repeat(300)}`);
    const brief = withRecipe({ parts: ["law", "cases", "policy", "scenario", "report", "forms"], only: { law: long, cases: long.slice(0, 4), policy: long, forms: long.slice(0, 2) }, report: "y".repeat(300) }, "z".repeat(6_000));
    expect(brief.length).toBeLessThanOrEqual(6_000);
    // Room for the plan itself: the 200 words the AI is asked for, and more.
    expect(withoutRecipe(brief).length).toBeGreaterThan(2_500);
  });

  it("keeps a name that has the mark between names in it as one", () => {
    const brief = withRecipe({ parts: ["law"], only: { law: ["§ 1 Stops; duty to obey"] }, report: null }, "");
    expect(readRecipe(brief)?.only.law).toEqual(["§ 1 Stops, duty to obey"]);
    expect(allowed(readRecipe(brief), "law", ["§ 1 Stops; duty to obey", "§ 2"], (s) => [s])).toEqual(["§ 1 Stops; duty to obey"]);
  });

  it("keeps what the library didn't have, for staff, apart from the plan", () => {
    const brief = withRecipe(tow, "Teach it.", ["No statute on failing to maintain a lane.", "Policy and law\ndiffer | on expired registration."]);
    expect(readGaps(brief)).toEqual(["No statute on failing to maintain a lane.", "Policy and law differ / on expired registration."]);
    expect(readRecipe(brief)).toEqual(tow);
    expect(withoutRecipe(brief)).toBe("Teach it.");
    expect(readGaps(withRecipe(tow, "Teach it."))).toEqual([]);
    expect(readGaps(withoutPicks(brief))).toEqual([]);
  });

  it("drops the names, not the parts, for another agency's library", () => {
    expect(readRecipe(withoutPicks(withRecipe(tow, "Teach it.")))).toEqual({ parts: tow.parts, only: {}, report: null });
  });
});

describe("what a lesson may use", () => {
  it("is only what was chosen, and not a section whose number starts the same", () => {
    expect(allowed(tow, "law", statutes, names)).toEqual([statutes[0]]);
    // Someone typed just the citation.
    expect(allowed({ ...tow, only: { law: ["O.C.G.A. § 40-6-48"] } }, "law", statutes, names)).toEqual([statutes[0]]);
  });

  it("is everything when it's left to AI, and nothing when the part is left out", () => {
    expect(allowed({ ...tow, only: {} }, "law", statutes, names)).toEqual(statutes);
    expect(allowed(null, "law", statutes, names)).toEqual(statutes);
    expect(allowed(tow, "cases", ["Terry v. Ohio"], (c) => [c])).toEqual([]);
    expect([leftToAi(tow, "law"), leftToAi(tow, "cases"), leftToAi({ ...tow, only: {} }, "law"), leftToAi(null, "cases")]).toEqual([false, false, true, true]);
  });
});

describe("whether a lesson has what was asked for", () => {
  const text = (body: string): Block => ({ id: "t001", type: "text", title: "", body });
  const block = (type: Block["type"]) => emptyBlock(type).block;

  it("notices a report nobody has to write, even with a model one to read", () => {
    const written = [text("Stop on reasonable suspicion [[law:3f2a9c1b]]. Store it when policy says [[policy:3f2a9c1b]]."), block("knowledge_check"), block("worked_example")];
    expect(missingParts(tow, written)).toEqual(["report"]);
    expect(missingParts(tow, [...written, block("practice")])).toEqual([]);
  });

  it("takes a statute, case, procedure or form shown as well as cited", () => {
    const all: Recipe = { parts: ["law", "cases", "policy", "scenario", "report", "forms"], only: {}, report: null };
    expect(missingParts(all, [])).toEqual(["law", "cases", "policy", "report", "forms"]);
    const opinion: Block = { ...(block("authority") as Extract<Block, { type: "authority" }>), kind: "case" };
    expect(missingParts(all, [block("authority"), opinion, block("procedure"), block("fix_it"), block("form_walkthrough")])).toEqual([]);
  });
});

describe("a test on several lessons", () => {
  it("covers what they have between them", () => {
    const law: Recipe = { parts: ["law"], only: { law: ["§ 1"] }, report: null };
    expect(mergeRecipes([law, tow])).toEqual({ parts: ["law", "policy", "scenario", "report"], only: { law: ["§ 1", tow.only.law![0]], policy: tow.only.policy }, report: "Incident report" });
    // One of them left the statutes to AI, so the test isn't held to the other's.
    expect(mergeRecipes([law, { ...tow, only: {} }])?.only).toEqual({});
  });

  it("may use anything when a lesson doesn't say", () => {
    expect(mergeRecipes([tow, null])).toBeNull();
    expect(mergeRecipes([])).toBeNull();
  });

  it("asks only for tasks on those parts that the library can test", () => {
    expect(tasksFor(["policy", "scenario", "report"], ["questions", "legal", "forms", "procedure"])).toEqual(["report", "questions", "procedure"]);
    expect(tasksFor(["cases"], ["questions", "legal"])).toEqual(["questions", "legal"]);
    expect(tasksFor(["forms"], ["questions"])).toEqual(["questions"]);
  });
});

describe("what the AI is told", () => {
  it("plans one lesson for everything, or several that combine parts", () => {
    expect(planningRules(tow, "one")).toMatch(/exactly one lesson/);
    expect(planningRules(tow, "one")).toMatch(/left out case law, forms/);
    expect(planningRules(tow, "several")).toMatch(/3 to 6 lessons/);
  });

  it("gives every part its place, and nothing to the rest", () => {
    const rules = writingRules(withRecipe(tow, "Teach it."))!;
    for (const part of ["Law:", "Policy:", "Scenario:", "Report writing:"]) expect(rules).toContain(`- ${part}`);
    expect(rules).not.toContain("- Case law:");
    expect(rules).toMatch(/Teach nothing on what they left out \(case law, forms\)/);
    expect(rules).toMatch(/isn't finished until it has an authority block, a knowledge_check block, a practice block\. Its last block is the practice/);
  });
});

describe("what the builder sends", () => {
  const id = "3f2a9c1b-0000-4000-8000-000000000000";
  const input = (over: object) => recipeInput.safeParse({ parts: ["law"], picks: { law: [], cases: [], policy: [], forms: [] }, reportTypeId: null, ...over });

  it("needs something to teach, not only a scenario", () => {
    expect(input({}).success).toBe(true);
    expect(input({ parts: [] }).success).toBe(false);
    expect(input({ parts: ["scenario"] }).error?.issues[0].message).toMatch(/needs something to teach/);
    expect(input({ parts: ["scenario", "report"] }).success).toBe(true);
  });

  it("is held to a few of each", () => {
    expect(input({ picks: { law: Array(7).fill(id), cases: [], policy: [], forms: [] } }).error?.issues[0].message).toMatch(/up to 6 under law/);
  });
});
