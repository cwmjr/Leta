import "server-only";
import { listTrainingCases, listTrainingStatutes } from "@/lib/law/training";
import { caseCitation } from "@/lib/law/types";
import { findLaw, findPolicy, type SearchContext } from "@/lib/tutor/find";
import { plainWords, type Recipe, type RecipeInput, type SourcePart } from "./recipe";
import { LessonWriterError, caseNames, sectionName, statuteNames } from "./write";

// For whoever makes a lesson in Build: what the library has for it, and the names of what they chose.

/** Something in the library to tick. */
export type Found = { id: string; label: string; hint: string };
export type FoundParts = Record<SourcePart, Found[]>;

const MAX_SHOWN = 60;

/** Puts the ones a search found first, in its order, then the rest as they were. */
function bestFirst<T>(items: T[], idOf: (item: T) => string, ranked: string[]): T[] {
  const place = new Map(ranked.map((id, i) => [id, i]));
  return [...items].sort((a, b) => (place.get(idOf(a)) ?? ranked.length) - (place.get(idOf(b)) ?? ranked.length)).slice(0, MAX_SHOWN);
}

const COMMON = new Set(["the", "and", "for", "can", "that", "with", "when", "what", "how", "who", "why", "are", "was", "not", "any", "our", "you", "your", "they", "then", "this", "has", "have", "from", "into", "make", "sure"]);
const telling = (text: string) => plainWords(text).split(" ").filter((w) => w.length > 2 && !COMMON.has(w));

/** How many of the query's words a text has, by how they start: "towing" finds "tow". */
function overlap(text: string, query: string): number {
  const words = telling(text);
  return new Set(telling(query).filter((w) => words.some((x) => x.startsWith(w) || w.startsWith(x)))).size;
}

/** Everything that could go in the lesson, part by part, best matches first. */
export async function findForLesson(ctx: SearchContext, query: string): Promise<FoundParts> {
  const { supabase: db, agency } = ctx;
  const q = query.trim().slice(0, 300);
  const [statutes, cases, law, passages, { data: procedures }, { data: forms }] = await Promise.all([
    listTrainingStatutes(agency.id),
    listTrainingCases(agency.id),
    q.length > 1 ? findLaw(ctx, q, { trainingOnly: true, sections: 12, cases: 6, feature: "lesson_sources" }) : [],
    q.length > 1 ? findPolicy(ctx, q, 20) : [],
    db.from("procedures").select("id, title, description").eq("agency_id", agency.id).is("archived_at", null).order("title").limit(200),
    db.from("department_forms").select("id, name, code, description").eq("agency_id", agency.id).is("archived_at", null).not("current_version_id", "is", null).order("name").limit(100),
  ]);
  const byWords = <T extends { id: string }>(items: T[], textOf: (item: T) => string) =>
    [...items].map((item) => ({ item, score: overlap(textOf(item), q) })).sort((a, b) => b.score - a.score).map((x) => x.item).slice(0, MAX_SHOWN);

  // Search finds passages; people choose the section a passage is in.
  const sections = new Map<string, Found>();
  for (const p of passages) {
    const document = p.label.replace(/, p\. [\d–]+$/, "");
    const label = p.title.split(" › ").at(-1) || document;
    const key = `${document}\n${label}`;
    if (!sections.has(key)) sections.set(key, { id: p.id, label, hint: p.label });
  }
  type ProcedureRow = { id: string; title: string; description: string };
  type FormRow = { id: string; name: string; code: string; description: string };
  return {
    law: bestFirst(statutes.filter((s) => !s.section.removed_at), (s) => s.law_section_id, law.filter((s) => s.kind === "law").map((s) => s.id)).map((s) => ({ id: s.law_section_id, label: s.section.citation, hint: s.section.heading })),
    cases: bestFirst(cases, (c) => c.case_id, law.filter((s) => s.kind === "case").map((s) => s.id)).map((c) => ({ id: c.case_id, label: c.caseLaw.name, hint: [caseCitation(c.caseLaw), c.caseLaw.treatment === "overruled" ? "Overruled" : ""].filter(Boolean).join(" · ") })),
    policy: [...sections.values(), ...byWords((procedures ?? []) as ProcedureRow[], (p) => `${p.title} ${p.description}`).map((p) => ({ id: p.id, label: p.title, hint: "Procedure" }))].slice(0, MAX_SHOWN),
    forms: byWords((forms ?? []) as FormRow[], (f) => `${f.name} ${f.code} ${f.description}`).map((f) => ({ id: f.id, label: f.name, hint: [f.code, f.description].filter(Boolean).join(" · ") })),
  };
}

/** What was ticked, by the names the library has for it. Each is looked up in the agency's own library, not taken on trust. */
export async function nameRecipe(ctx: SearchContext, input: RecipeInput): Promise<Recipe> {
  const { supabase: db, agency } = ctx;
  // What's ticked under a part that's left out doesn't count.
  const picked = (part: SourcePart) => (input.parts.includes(part) ? [...new Set(input.picks[part])] : []);
  const [law, cases, policy, forms] = [picked("law"), picked("cases"), picked("policy"), picked("forms")];
  const wantsReport = input.parts.includes("report") && input.reportTypeId !== null;
  const none = { data: [] as Record<string, unknown>[] };
  const [statutes, trainingCases, passages, procedures, formRows, report] = await Promise.all([
    law.length ? listTrainingStatutes(agency.id) : [],
    cases.length ? listTrainingCases(agency.id) : [],
    policy.length ? db.from("standards_chunks").select("id, heading, document:standards_documents!inner(title)").eq("agency_id", agency.id).in("id", policy) : none,
    policy.length ? db.from("procedures").select("id, title").eq("agency_id", agency.id).is("archived_at", null).in("id", policy) : none,
    forms.length ? db.from("department_forms").select("id, name").eq("agency_id", agency.id).is("archived_at", null).in("id", forms) : none,
    wantsReport ? db.from("report_types").select("name").eq("agency_id", agency.id).is("archived_at", null).eq("id", input.reportTypeId!).maybeSingle() : { data: null },
  ]);
  const only = {
    law: statutes.filter((s) => law.includes(s.law_section_id)).map((s) => statuteNames(s)[0].trim()),
    cases: trainingCases.filter((c) => cases.includes(c.case_id)).map((c) => caseNames(c)[0]),
    policy: [
      ...((passages.data ?? []) as unknown as { heading: string; document: { title: string } }[]).map((p) => sectionName(p.document.title, p.heading)),
      ...((procedures.data ?? []) as { title: string }[]).map((p) => p.title),
    ],
    forms: ((formRows.data ?? []) as { name: string }[]).map((f) => f.name),
  };
  const gone = only.law.length < law.length || only.cases.length < cases.length || only.policy.length < policy.length || only.forms.length < forms.length || (wantsReport && !report.data);
  if (gone) throw new LessonWriterError("Something you chose isn't in your library any more. Search again and choose what to use.");
  return { parts: input.parts, only, report: (report.data as { name: string } | null)?.name ?? null };
}
