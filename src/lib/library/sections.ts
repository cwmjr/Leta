// The Library's sections, grouped by how much a new agency needs them. Pure: the Library's side menu and its overview
// both read it.

export type LibraryGroupId = "start" | "as_needed" | "organize";

export const LIBRARY_GROUPS: { id: LibraryGroupId; title: string; note: string }[] = [
  { id: "start", title: "Start Here", note: "Everything AI writes for your agency is based on these." },
  { id: "as_needed", title: "Add When You Need Them", note: "For practice on your own forms, procedures in scenarios, and body-cam scenarios." },
  { id: "organize", title: "AI Can Suggest These", note: "Ways to group and track training. Let AI read your documents and suggest them." },
];

export type LibrarySection = {
  /** Under the Library's address. */
  path: string;
  label: string;
  /** What it's for, in a line. */
  about: string;
  group: LibraryGroupId;
  /** Other addresses that belong to it. */
  also?: string[];
};

export const LIBRARY_SECTIONS: LibrarySection[] = [
  { path: "/documents", label: "Documents", about: "Your policy manual, report-writing guide and general orders.", group: "start" },
  { path: "/training-set", label: "Statutes and cases", about: "The law your trainees learn. Lessons, scenarios and the tutor use only these.", group: "start", also: ["/law", "/cases"] },
  { path: "/forms", label: "Forms", about: "Your agency's forms, for walkthroughs and practice on the real form.", group: "as_needed" },
  { path: "/procedures", label: "Procedures", about: "Steps trainees lay out in scenarios, like an impound or a DUI arrest.", group: "as_needed" },
  { path: "/report-types", label: "Report types", about: "Your reports' sections and what each is scored on. Start from a template.", group: "as_needed" },
  { path: "/footage", label: "Footage", about: "Body-cam video for scenarios. YouTube links work without it.", group: "as_needed" },
  { path: "/categories", label: "Categories and events", about: "Kinds of call, to group lessons and scenarios.", group: "organize" },
  { path: "/objectives", label: "Objectives", about: "What trainees should be able to do, for tracking mastery.", group: "organize" },
  { path: "/policy-rules", label: "Policy rules", about: "Which forms and procedures each kind of call needs.", group: "organize" },
];
