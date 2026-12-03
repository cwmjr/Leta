import "server-only";
import { caseCitation, type LawElement } from "@/lib/law/types";
import type { Db } from "@/lib/law/owner";
import { mapLimit } from "@/lib/map-limit";
import { passageLabel } from "@/lib/tutor/find";
import { citedRefs, makeRef, parseRef, refRange } from "@/lib/tutor/refs";
import { citableText, type Block } from "./blocks";
import type { LessonSource, LessonSourceKind } from "./types";

const EXCERPT_CHARS = 3_500;
const short = (id: string) => id.slice(0, 8).toLowerCase();

const source = (kind: LessonSourceKind, ref: string, label: string, excerpt: string, ids: Partial<LessonSource>): LessonSource => ({
  kind,
  ref,
  label: label.trim().slice(0, 400) || ref,
  excerpt: excerpt.slice(0, EXCERPT_CHARS),
  law_section_id: null,
  case_id: null,
  document_id: null,
  form_id: null,
  procedure_id: null,
  body_hash: null,
  ...ids,
});

/** Everything a lesson relies on: what its text cites and what its blocks show. */
function refsIn(blocks: Block[]): { cited: string[]; shown: { kind: LessonSourceKind; id: string }[] } {
  const shown = blocks.flatMap((b): { kind: LessonSourceKind; id: string }[] => {
    if (b.type === "authority" && b.sourceId) return [{ kind: b.kind, id: b.sourceId }];
    if ((b.type === "form_walkthrough" || b.type === "form_practice") && b.formId) return [{ kind: "form", id: b.formId }];
    if (b.type === "procedure" && b.procedureId) return [{ kind: "procedure", id: b.procedureId }];
    return [];
  });
  return { cited: citedRefs(citableText(blocks)), shown };
}

async function lookUp(db: Db, agencyId: string, kind: LessonSourceKind, from: string, to: string): Promise<LessonSource | null> {
  const ours = (r: { agency_id: string | null }) => r.agency_id === null || r.agency_id === agencyId;
  switch (kind) {
    case "law": {
      const { data } = await db.from("law_sections").select("id, agency_id, citation, heading, body, body_hash").gte("id", from).lte("id", to).limit(5);
      const s = (data ?? []).find(ours);
      return s ? source("law", makeRef("law", s.id), `${s.citation} ${s.heading}`, s.body, { law_section_id: s.id, body_hash: s.body_hash }) : null;
    }
    case "case": {
      const { data } = await db.from("case_law").select("id, agency_id, name, citation, decided_on, holding, rules, summary_status").gte("id", from).lte("id", to).limit(5);
      const c = (data ?? []).find(ours);
      if (!c) return null;
      const brief = c.summary_status === "verified" ? [c.holding, ...(c.rules as LawElement[]).map((r) => `- ${r.text}`)].join("\n") : "";
      return source("case", makeRef("case", c.id), [c.name, caseCitation(c)].filter(Boolean).join(", "), brief, { case_id: c.id });
    }
    case "policy": {
      const { data } = await db
        .from("standards_chunks")
        .select("id, document_id, heading, content, page_from, page_to, document:standards_documents!inner(title)")
        .eq("agency_id", agencyId)
        .gte("id", from)
        .lte("id", to)
        .limit(1);
      const p = data?.[0] as unknown as { id: string; document_id: string; heading: string; content: string; page_from: number | null; page_to: number | null; document: { title: string } } | undefined;
      if (!p) return null;
      // A lesson often cites several passages of one page, so say which each is.
      const section = p.heading.split(" › ").at(-1);
      return source("policy", makeRef("policy", p.id), [passageLabel(p.document.title, p.page_from, p.page_to), section].filter(Boolean).join(": "), p.content, { document_id: p.document_id });
    }
    case "form": {
      const { data } = await db.from("department_forms").select("id, name").eq("agency_id", agencyId).gte("id", from).lte("id", to).limit(1);
      return data?.[0] ? source("form", `form:${short(data[0].id)}`, data[0].name, "", { form_id: data[0].id }) : null;
    }
    case "procedure": {
      const { data } = await db.from("procedures").select("id, title").eq("agency_id", agencyId).gte("id", from).lte("id", to).limit(1);
      return data?.[0] ? source("procedure", `procedure:${short(data[0].id)}`, data[0].title, "", { procedure_id: data[0].id }) : null;
    }
  }
}

/**
 * Works out the rows for lesson_sources. Sources the lesson already had keep what was recorded when it
 * was written, so a later change to the law can be noticed; `refresh` records them as they are now.
 * `missing` is what the text cites that isn't in the agency's library.
 */
export async function lessonSources(
  db: Db,
  agencyId: string,
  blocks: Block[],
  recorded: LessonSource[],
  { refresh = false }: { refresh?: boolean } = {},
): Promise<{ sources: LessonSource[]; missing: string[] }> {
  const { cited, shown } = refsIn(blocks);
  const wanted = new Map<string, { kind: LessonSourceKind; from: string; to: string }>();
  for (const ref of cited) {
    const parsed = parseRef(ref);
    if (!parsed) continue;
    const [from, to] = refRange(parsed.prefix);
    wanted.set(ref, { kind: parsed.kind, from, to });
  }
  for (const s of shown) wanted.set(`${s.kind}:${short(s.id)}`, { kind: s.kind, from: s.id, to: s.id });

  const known = new Map(recorded.map((s) => [s.ref, s]));
  const missing: string[] = [];
  const found = await mapLimit([...wanted], 8, async ([ref, w]) => {
    const before = known.get(ref);
    if (before && !refresh) return before;
    // A passage from a document that has since been re-read keeps its recorded text.
    const now = (await lookUp(db, agencyId, w.kind, w.from, w.to)) ?? before ?? null;
    if (!now) missing.push(ref);
    return now;
  });
  return { sources: found.filter((s) => s !== null), missing };
}
