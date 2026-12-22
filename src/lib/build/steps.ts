// The admin's way through setting up training, in order, and where they are on it. Pure, so the Build page and its
// tests agree.

export type StepState = "done" | "next" | "later" | "optional";
export type StepKey = "policy" | "laws" | "standards" | "materials" | "training";

/** What the agency has so far, counted. */
export type BuildCounts = {
  policyDocs: number;
  /** What AI set up from the policy: categories, objectives, procedures and policy rules. */
  categories: number;
  objectives: number;
  procedures: number;
  rules: number;
  statutes: number;
  cases: number;
  reportManuals: number;
  reportTypes: number;
  videos: number;
  forms: number;
  modules: number;
  publishedModules: number;
  tests: number;
  publishedTests: number;
};

export type BuildStep = {
  key: StepKey;
  /** Under /a/[agency]. */
  path: string;
  title: string;
  about: string;
  /** What's there, in words; null when nothing is. */
  summary: string | null;
  state: StepState;
};

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const list = (parts: (string | false | 0)[]) => parts.filter(Boolean).join(", ") || null;

const STEPS: { key: StepKey; path: string; title: string; about: string; optional?: boolean; done: (c: BuildCounts) => boolean; summary: (c: BuildCounts) => string | null }[] = [
  {
    key: "policy",
    path: "/build/policy",
    title: "Policy",
    about: "Upload your policy manual and general orders. The rest of your library is set up from them.",
    done: (c) => c.policyDocs > 0,
    summary: (c) =>
      c.policyDocs
        ? [n(c.policyDocs, "document"), list([c.categories && n(c.categories, "category", "categories"), c.objectives && n(c.objectives, "objective"), c.procedures && n(c.procedures, "procedure"), c.rules && n(c.rules, "policy rule")])].filter(Boolean).join(" · ")
        : null,
  },
  {
    key: "laws",
    path: "/build/laws",
    title: "Laws",
    about: "Choose the statutes and cases you train on, from your state's code.",
    done: (c) => c.statutes + c.cases > 0,
    summary: (c) => list([c.statutes && n(c.statutes, "statute"), c.cases && n(c.cases, "case")]),
  },
  {
    key: "standards",
    path: "/build/standards",
    title: "Report standards",
    about: "Upload your report-writing manual. Your report types, and what each is scored on, are built from it.",
    done: (c) => c.reportManuals > 0 || c.reportTypes > 0,
    summary: (c) => list([c.reportManuals && n(c.reportManuals, "manual"), c.reportTypes && n(c.reportTypes, "report type")]),
  },
  {
    key: "materials",
    path: "/build/materials",
    title: "Footage and forms",
    about: "Add body-cam footage and your agency's forms, for tests built on them. Optional.",
    optional: true,
    done: (c) => c.videos + c.forms > 0,
    summary: (c) => list([c.videos && n(c.videos, "video"), c.forms && n(c.forms, "form")]),
  },
  {
    key: "training",
    path: "/build/training",
    title: "Lessons and tests",
    about: "Say what to teach and tick what goes in: law, case law, policy, a scenario, report writing. Elassan writes it for you to check and publish.",
    done: (c) => c.publishedModules > 0,
    summary: (c) => list([c.modules && `${n(c.modules, "topic")}${c.publishedModules ? ` (${c.publishedModules} published)` : ""}`, c.tests && `${n(c.tests, "test")}${c.publishedTests ? ` (${c.publishedTests} published)` : ""}`]),
  },
];

/** Each step with where it stands. The first required step not done is next; the rest not done are for later. */
export function buildSteps(c: BuildCounts): BuildStep[] {
  let nextFound = false;
  return STEPS.map((s) => {
    const done = s.done(c);
    let state: StepState;
    if (done) state = "done";
    else if (s.optional) state = "optional";
    else if (!nextFound) {
      state = "next";
      nextFound = true;
    } else state = "later";
    return { key: s.key, path: s.path, title: s.title, about: s.about, summary: s.summary(c), state };
  });
}

/** Every required step is done: there's training to give out. */
export const readyToAssign = (steps: BuildStep[]) => steps.every((s) => s.state === "done" || s.state === "optional");

/** The reports nearly every agency writes, set up when the report manual is uploaded. More are a click each. */
export const DEFAULT_REPORTS = ["incident", "arrest", "supplemental"];
