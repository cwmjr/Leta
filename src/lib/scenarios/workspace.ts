import "server-only";
import { listTrainingCases, listTrainingStatutes } from "@/lib/law/training";
import type { Db } from "@/lib/law/owner";
import { caseCitation } from "@/lib/law/types";
import type { Block } from "@/lib/learn/blocks";
import { loadLessonLibrary } from "@/lib/learn/library";
import type { LessonForm, LessonLibrary } from "@/lib/learn/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { FOOTAGE_BUCKET } from "./footage";
import { asBlocks, readContent, readKeys, type Media, type Scenario, type ScenarioContent } from "./content";
import type { FormChoice, FormsMode, PlayableVideo, WorkspaceLibrary } from "./types";
import type { Work } from "./work";

/** Long enough for any test. A link works for whoever has it, so it shouldn't last much longer. */
const VIDEO_LINK_SECONDS = 4 * 60 * 60;

/**
 * A version's facts with its answers, read with the server's own key. Callers must first have loaded the
 * submission (or the draft) as the signed-in user, so row-level security has confirmed they may work with it,
 * and must not pass the answers on before they may be seen.
 */
export async function loadScenario(agencyId: string, versionId: string): Promise<Scenario> {
  const admin = createAdminClient();
  const [version, keys] = await Promise.all([
    admin.from("scenario_versions").select("content").eq("agency_id", agencyId).eq("id", versionId).maybeSingle(),
    admin.from("scenario_keys").select("keys").eq("agency_id", agencyId).eq("version_id", versionId).maybeSingle(),
  ]);
  if (version.error || keys.error || !version.data) throw new Error(`Couldn't read the scenario: ${version.error?.message ?? keys.error?.message ?? "it isn't there"}`);
  return { content: readContent(version.data.content), keys: readKeys(keys.data?.keys) };
}

/** A statute can reach the same degree in several ways. */
export const degreeNames = (degrees: { degree: string }[]) => [...new Set(degrees.map((d) => d.degree).filter(Boolean))];

const formBlock = (formId: string, formVersionId: string): Block => ({ id: formVersionId, type: "form_practice", title: "", formId, formVersionId, instructions: "", facts: "" });

/** The statutes, cases, forms and procedures in a scenario's answers, and the forms a trainee filled in. */
export async function scenarioLibrary(agencyId: string, scenario: Scenario, work?: Work, db?: Db): Promise<LessonLibrary> {
  const filled = Object.values(work?.tasks ?? {}).flatMap((r) => (r.type === "forms" ? r.forms.map((f) => formBlock(f.formId, f.versionId)) : []));
  return loadLessonLibrary(agencyId, [...asBlocks(scenario).blocks, ...filled], db);
}

/** Guidance says how a cell should be filled in, so it goes away when the book is closed. */
const forTrainee = (form: LessonForm, libraryOpen: boolean): LessonForm => (libraryOpen ? form : { ...form, fields: form.fields.map((f) => ({ ...f, guidance: "" })) });

/** The same for what goes in each section of a report. */
export const withoutGuidance = (content: ScenarioContent): ScenarioContent => ({
  ...content,
  tasks: content.tasks.map((t) => (t.type === "report" ? { ...t, sections: t.sections.map((s) => ({ ...s, guidance: "" })) } : t)),
});

/** One of the agency's published forms, for a trainee who works out that it's needed. */
export async function loadWorkForm(agencyId: string, formId: string, versionId: string, libraryOpen: boolean): Promise<LessonForm | null> {
  const form = (await loadLessonLibrary(agencyId, [formBlock(formId, versionId)])).forms[versionId];
  return form?.formId === formId ? forTrainee(form, libraryOpen) : null;
}

/**
 * Everything a trainee can choose from while they work, and nothing that says which is right. Statutes and
 * cases in the answers are always among the choices, even if the training set has changed since.
 */
export async function loadWorkspace(agencyId: string, scenario: Scenario, rules: { formsMode: FormsMode; libraryOpen: boolean }, work: Work): Promise<WorkspaceLibrary> {
  const { content, keys } = scenario;
  const supabase = await createClient();
  const asksLaw = content.tasks.some((t) => t.type === "legal");
  const asksForms = content.tasks.some((t) => t.type === "forms");
  const answers = content.tasks.flatMap((t) => {
    const key = keys.tasks[t.id];
    return key ? [key] : [];
  });
  const needed = answers.flatMap((k) => (k.type === "forms" ? k.forms.filter((f) => f.formVersionId) : []));

  const [statutes, cases, inAnswers, published] = await Promise.all([
    asksLaw ? listTrainingStatutes(agencyId) : [],
    asksLaw ? listTrainingCases(agencyId) : [],
    scenarioLibrary(agencyId, scenario, work, createAdminClient() as unknown as Db),
    asksForms && rules.formsMode === "identify"
      ? supabase.from("department_forms").select("id, name, description, current_version_id").eq("agency_id", agencyId).is("archived_at", null).not("current_version_id", "is", null).order("name").limit(500).then((r) => r.data ?? [])
      : [],
  ]);

  const statuteChoices = new Map(statutes.filter((s) => !s.section.removed_at).map((s) => [s.law_section_id, { id: s.law_section_id, label: `${s.section.citation} ${s.section.heading}`.trim(), degrees: degreeNames(s.degrees) }]));
  const caseChoices = new Map(cases.map((c) => [c.case_id, { id: c.case_id, label: [c.caseLaw.name, caseCitation(c.caseLaw)].filter(Boolean).join(", ") }]));
  for (const key of answers) {
    if (key.type !== "legal") continue;
    for (const o of [...key.offenses, ...key.wrong]) {
      const law = inAnswers.laws[o.sectionId];
      if (law && !statuteChoices.has(o.sectionId)) statuteChoices.set(o.sectionId, { id: law.id, label: `${law.citation} ${law.heading}`.trim(), degrees: degreeNames(law.degrees) });
      // The right degree has to be among the choices, whatever has happened to the statute's degrees since.
      const choice = statuteChoices.get(o.sectionId);
      if (choice && choice.degrees.length > 1 && "degree" in o && o.degree && !choice.degrees.includes(o.degree)) choice.degrees = [...choice.degrees, o.degree].sort((a, b) => a.localeCompare(b));
    }
    for (const c of key.cases) {
      const found = inAnswers.cases[c.caseId];
      if (found && !caseChoices.has(c.caseId)) caseChoices.set(c.caseId, { id: found.id, label: [found.name, found.citation].filter(Boolean).join(", ") });
    }
  }
  // One degree to choose from would give the answer away, so it's typed instead.
  for (const choice of statuteChoices.values()) if (choice.degrees.length < 2) choice.degrees = [];
  const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, "en", { numeric: true });

  let forms: FormChoice[];
  if (rules.formsMode === "shown") {
    forms = needed.flatMap((f) => {
      const form = inAnswers.forms[f.formVersionId];
      return form ? [{ formId: form.formId, versionId: form.versionId, name: form.name, description: "" }] : [];
    });
  } else {
    // A form in the answers is offered in the version its answers were written for.
    const pinned = new Map(needed.flatMap((f) => (inAnswers.forms[f.formVersionId] ? [[f.formId, f.formVersionId] as const] : [])));
    forms = published.map((f) => ({ formId: f.id, versionId: pinned.get(f.id) ?? f.current_version_id, name: f.name, description: f.description }));
    for (const [formId, versionId] of pinned) if (!forms.some((f) => f.formId === formId)) forms.push({ formId, versionId, name: inAnswers.forms[versionId].name, description: "" });
    forms.sort((a, b) => a.name.localeCompare(b.name));
  }
  // Forms that are only in the answers stay on the server until the trainee chooses them.
  const chosen = new Set(Object.values(work.tasks).flatMap((r) => (r.type === "forms" ? r.forms.map((f) => f.versionId) : [])));
  const visible = forms.map((f) => f.versionId).filter((v) => rules.formsMode === "shown" || chosen.has(v));
  return {
    statutes: [...statuteChoices.values()].sort(byLabel),
    cases: [...caseChoices.values()].sort(byLabel),
    formsMode: rules.formsMode,
    forms,
    loadedForms: Object.fromEntries(visible.flatMap((v) => (inAnswers.forms[v] ? [[v, forTrainee(inAnswers.forms[v], rules.libraryOpen)]] : []))),
  };
}

type Viewer = { agencyId: string; userId: string; purpose: "library" | "studio" | "test" | "review"; submissionId?: string };

/**
 * A link to play a piece of the agency's footage, and a line in its access log. Callers must first have
 * checked that the person may watch it: as staff, or through the submission they're working on.
 */
export async function footageLink(viewer: Viewer, videoId: string): Promise<PlayableVideo> {
  const admin = createAdminClient();
  const { data: video } = await admin.from("video_assets").select("id, title, storage_path").eq("agency_id", viewer.agencyId).eq("id", videoId).maybeSingle();
  if (!video) return { missing: true };
  const { data: signed, error } = await admin.storage.from(FOOTAGE_BUCKET).createSignedUrl(video.storage_path, VIDEO_LINK_SECONDS);
  if (error || !signed) {
    console.error("Couldn't sign a footage link", error?.message);
    return { missing: true };
  }
  const { error: logError } = await admin
    .from("video_access_log")
    .insert({ agency_id: viewer.agencyId, video_id: video.id, video_title: video.title, user_id: viewer.userId, submission_id: viewer.submissionId ?? null, purpose: viewer.purpose });
  // No record, no footage.
  if (logError) throw new Error(`Couldn't record who's watching: ${logError.message}`);
  return { url: signed.signedUrl, title: video.title };
}

/** The scenario's own footage, or null when it has none or plays from YouTube. */
export async function scenarioVideo(viewer: Viewer, media: Media | null): Promise<PlayableVideo | null> {
  return media?.type === "footage" && media.videoId ? footageLink(viewer, media.videoId) : null;
}
