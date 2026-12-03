// Problems only the agency's library can show: a lesson that uses something trainees can't open. Pure.

import type { LessonContent, LessonProblem } from "./blocks";
import type { FormField } from "@/lib/library/types";

/** What the agency has, by id. Forms are by version and need their cells. */
type Available = {
  laws: Record<string, unknown>;
  cases: Record<string, unknown>;
  procedures: Record<string, unknown>;
  forms: Record<string, { fields: Pick<FormField, "key" | "label" | "field_type">[] }>;
};

/** "Frisks" and "Vehicle impounds"; with more than three, the rest are counted. */
export function listTitles(titles: string[]): string {
  const quoted = titles.slice(0, 3).map((t) => `"${t}"`);
  if (titles.length > 3) quoted.push(`${titles.length - 3} more`);
  return quoted.length > 1 ? `${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)}` : (quoted[0] ?? "");
}

const some = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

export function libraryProblems({ blocks, keys }: LessonContent, library: Available): LessonProblem[] {
  const out: LessonProblem[] = [];
  for (const block of blocks) {
    const say = (message: string) => out.push({ blockId: block.id, message });
    switch (block.type) {
      case "authority":
        if (block.sourceId && !(block.kind === "law" ? library.laws : library.cases)[block.sourceId]) say(`That ${block.kind === "law" ? "statute" : "case"} isn't in your library any more. Choose another.`);
        break;
      case "procedure":
        if (block.procedureId && !library.procedures[block.procedureId]) say("That procedure isn't in your library any more. Choose another.");
        break;
      case "form_walkthrough":
      case "form_practice": {
        if (!block.formVersionId) break;
        const form = library.forms[block.formVersionId];
        if (!form) {
          say("That form isn't in your library any more. Choose another.");
          break;
        }
        const fields = new Map(form.fields.map((f) => [f.key, f]));
        const key = keys[block.id];
        const used = block.type === "form_walkthrough" ? block.steps.map((s) => s.fieldKey) : key?.type === "form_practice" ? key.fields.map((f) => f.fieldKey) : [];
        const gone = used.filter((k) => !fields.has(k)).length;
        if (gone) say(`${some(gone, "answer is", "answers are")} for cells this version of the form doesn't have. Remove ${gone === 1 ? "it" : "them"}.`);
        if (block.type === "form_practice" && key?.type === "form_practice") {
          for (const k of key.fields) {
            const field = fields.get(k.fieldKey);
            if (field && field.field_type !== "checkbox" && !k.blank && !k.expected.some((e) => e.trim())) say(`Give the right answer for "${field.label}", or remove it.`);
          }
        }
        break;
      }
    }
  }
  return out;
}
