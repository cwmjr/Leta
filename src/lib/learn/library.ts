import "server-only";
import { signPages } from "@/lib/library/forms";
import type { FormField, FormPage, ProcedureStep } from "@/lib/library/types";
import { caseCitation, type CaseTreatment, type LawDegree, type LawElement } from "@/lib/law/types";
import { createClient } from "@/lib/supabase/server";
import type { TutorSource } from "@/lib/tutor/refs";
import type { Block } from "./blocks";
import type { Db } from "@/lib/law/owner";
import { SOURCE_CHANGED, type LessonLibrary, type LessonSource } from "./types";

const unique = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((x): x is string => !!x && /^[0-9a-f-]{36}$/i.test(x)))];

/**
 * Loads the statutes, cases, forms and procedures a lesson's blocks show. Runs as the member, so
 * row-level security applies, and keeps to this agency's library. For a public link, `db` is the server's
 * own client, and the blocks must come from get_shared_content.
 */
export async function loadLessonLibrary(agencyId: string, blocks: Block[], db?: Db): Promise<LessonLibrary> {
  const supabase = db ?? (await createClient());
  const lawIds = unique(blocks.map((b) => (b.type === "authority" && b.kind === "law" ? b.sourceId : null)));
  const caseIds = unique(blocks.map((b) => (b.type === "authority" && b.kind === "case" ? b.sourceId : null)));
  const versionIds = unique(blocks.map((b) => (b.type === "form_walkthrough" || b.type === "form_practice" ? b.formVersionId : null)));
  const procedureIds = unique(blocks.map((b) => (b.type === "procedure" ? b.procedureId : null)));
  const none = { data: [] as never[] };

  const [laws, elements, cases, versions, fields, procedures] = await Promise.all([
    lawIds.length ? supabase.from("law_sections").select("id, agency_id, citation, heading, body, body_hash, removed_at").in("id", lawIds) : none,
    lawIds.length
      ? supabase
          .from("agency_training_statutes")
          .select("law_section_id, elements, degrees, note, elements_body_hash")
          .eq("agency_id", agencyId)
          .eq("elements_status", "verified")
          .in("law_section_id", lawIds)
      : none,
    caseIds.length
      ? supabase.from("case_law").select("id, agency_id, name, citation, court, decided_on, holding, rules, summary_status, treatment, treatment_note").in("id", caseIds)
      : none,
    versionIds.length
      ? supabase.from("form_versions").select("id, form_id, pages, form:department_forms!form_versions_agency_id_form_id_fkey(name)").eq("agency_id", agencyId).in("id", versionIds)
      : none,
    versionIds.length
      ? supabase
          .from("form_fields")
          .select("form_version_id, key, label, field_type, options, page, x, y, w, h, font_size, max_length, tab_order, required, guidance, grading_method, points")
          .eq("agency_id", agencyId)
          .in("form_version_id", versionIds)
          .order("tab_order")
      : none,
    procedureIds.length ? supabase.from("procedures").select("id, title, description, steps, flowchart").eq("agency_id", agencyId).in("id", procedureIds) : none,
  ]);

  const ours = <T extends { agency_id: string | null }>(rows: T[] | null) => (rows ?? []).filter((r) => r.agency_id === null || r.agency_id === agencyId);
  type Verified = { law_section_id: string; elements: LawElement[]; degrees: LawDegree[]; note: string; elements_body_hash: string | null };
  const verified = new Map(((elements.data ?? []) as Verified[]).map((e) => [e.law_section_id, e]));

  type LawRow = { id: string; agency_id: string | null; citation: string; heading: string; body: string; body_hash: string; removed_at: string | null };
  type CaseRow = {
    id: string; agency_id: string | null; name: string; citation: string; court: string; decided_on: string | null; holding: string;
    rules: LawElement[]; summary_status: string; treatment: CaseTreatment; treatment_note: string;
  };
  type VersionRow = { id: string; form_id: string; pages: FormPage[]; form: { name: string } | null };
  type FieldRow = FormField & { form_version_id: string };

  const library: LessonLibrary = { laws: {}, cases: {}, forms: {}, procedures: {} };
  for (const s of ours(laws.data as LawRow[] | null)) {
    const v = verified.get(s.id);
    // Elements written for an older text of the statute aren't shown as if they were current.
    const current = v && v.elements_body_hash === s.body_hash ? v : null;
    library.laws[s.id] = {
      id: s.id,
      citation: s.citation,
      heading: s.heading,
      body: s.body,
      elements: current?.elements ?? [],
      degrees: current?.degrees ?? [],
      note: current?.note ?? "",
      removed: s.removed_at !== null,
    };
  }
  for (const c of ours(cases.data as CaseRow[] | null)) {
    const isVerified = c.summary_status === "verified";
    library.cases[c.id] = {
      id: c.id,
      name: c.name,
      citation: caseCitation(c),
      court: c.court,
      holding: isVerified ? c.holding : "",
      rules: isVerified ? c.rules : [],
      verified: isVerified,
      treatment: c.treatment,
      treatmentNote: c.treatment_note,
    };
  }
  await Promise.all(
    ((versions.data ?? []) as unknown as VersionRow[]).map(async (v) => {
      library.forms[v.id] = {
        versionId: v.id,
        formId: v.form_id,
        name: v.form?.name ?? "Form",
        pages: (await signPages(v.pages, undefined, supabase)).map(({ url, width, height }) => ({ url, width, height })),
        fields: ((fields.data ?? []) as unknown as FieldRow[])
          .filter((f) => f.form_version_id === v.id)
          .map((f) => ({ ...f, font_size: f.font_size === null ? null : Number(f.font_size), points: Number(f.points) })),
      };
    }),
  );
  for (const p of (procedures.data ?? []) as { id: string; title: string; description: string; steps: ProcedureStep[]; flowchart: string }[]) library.procedures[p.id] = p;
  return library;
}

/** A lesson's recorded sources in the form citation chips and source cards use. */
export type CitedSource = Pick<LessonSource, "kind" | "ref" | "label" | "excerpt" | "law_section_id" | "case_id" | "body_hash">;

export async function citableSources(agencyId: string, sources: CitedSource[], db?: Db): Promise<TutorSource[]> {
  const supabase = db ?? (await createClient());
  const lawIds = unique(sources.map((s) => s.law_section_id));
  const caseIds = unique(sources.map((s) => s.case_id));
  const none = { data: [] as never[] };
  const [laws, cases, trainedLaws, trainedCases] = await Promise.all([
    lawIds.length ? supabase.from("law_sections").select("id, body_hash, removed_at").in("id", lawIds) : none,
    caseIds.length ? supabase.from("case_law").select("id, treatment, treatment_note").in("id", caseIds) : none,
    lawIds.length ? supabase.from("agency_training_statutes").select("law_section_id").eq("agency_id", agencyId).in("law_section_id", lawIds) : none,
    caseIds.length ? supabase.from("agency_training_cases").select("case_id").eq("agency_id", agencyId).in("case_id", caseIds) : none,
  ]);
  const lawById = new Map(((laws.data ?? []) as { id: string; body_hash: string; removed_at: string | null }[]).map((l) => [l.id, l]));
  const caseById = new Map(((cases.data ?? []) as { id: string; treatment: CaseTreatment; treatment_note: string }[]).map((c) => [c.id, c]));
  const trained = new Set([
    ...((trainedLaws.data ?? []) as { law_section_id: string }[]).map((t) => t.law_section_id),
    ...((trainedCases.data ?? []) as { case_id: string }[]).map((t) => t.case_id),
  ]);

  return sources.flatMap((s): TutorSource[] => {
    if (s.kind === "form" || s.kind === "procedure") return [];
    const warnings: string[] = [];
    if (s.kind === "law") {
      const law = s.law_section_id ? lawById.get(s.law_section_id) : undefined;
      if (!law || law.removed_at) warnings.push("This section is no longer in the code. Check with your FTO before relying on it.");
      else if (s.body_hash && s.body_hash !== law.body_hash) warnings.push(SOURCE_CHANGED);
    }
    if (s.kind === "case") {
      const c = s.case_id ? caseById.get(s.case_id) : undefined;
      if (c?.treatment === "overruled") warnings.push(`Overruled${c.treatment_note ? `: ${c.treatment_note}` : ""}. It is not good law.`);
      if (c?.treatment === "limited") warnings.push(`Limited by later decisions${c.treatment_note ? `: ${c.treatment_note}` : ""}.`);
    }
    const id = s.law_section_id ?? s.case_id ?? "";
    return [
      { ref: s.ref, kind: s.kind, id, label: s.label, title: "", text: s.excerpt, partial: s.kind !== "policy", in_training: s.kind === "policy" || trained.has(id), warnings },
    ];
  });
}
