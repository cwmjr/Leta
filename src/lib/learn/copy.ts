// Turns a lesson written for the demo agency into a draft for another one. Law both can use comes along.
// The demo agency's own policy, forms and procedures can't, so every reference to them comes out, with a
// note saying what to put in its place. Pure, so it can be unit-tested.

import { keepCitations } from "@/lib/tutor/refs";
import type { Block, LessonContent, LessonKeys } from "./blocks";
import { tidyContent } from "./blocks";

export type DemoLesson = {
  title: string;
  summary: string;
  brief: string;
  ai_generated: boolean;
  blocks: Block[];
  keys: LessonKeys;
  /** What each source is called, by ref: "policy:3f2a9c1b" -> "Policy Manual, p. 12". */
  names: Record<string, string>;
};

export type DemoModule = { title: string; description: string; lessons: DemoLesson[] };

/** The block with every Markdown field that can cite sources changed by `change`. */
function mapCitable(block: Block, change: (text: string) => string): Block {
  switch (block.type) {
    case "text":
      return { ...block, body: change(block.body) };
    case "authority":
    case "procedure":
      return { ...block, note: change(block.note) };
    case "worked_example":
      return { ...block, intro: change(block.intro) };
    case "fix_it":
    case "practice":
    case "form_practice":
      return { ...block, instructions: change(block.instructions) };
    case "clip":
      return { ...block, caption: change(block.caption) };
    default:
      return block;
  }
}

const listed = (items: Iterable<string>) => [...new Set(items)].join("; ");
const short = (id: string) => id.slice(0, 8).toLowerCase();

/** `usable` is the refs of law and cases the new agency can use: "law:3f2a9c1b". */
export function adaptLesson(lesson: DemoLesson, usable: ReadonlySet<string>): { content: LessonContent; notes: string[] } {
  const nameOf = (ref: string) => lesson.names[ref] ?? ref;
  const notes = ["Copied from a demo lesson. Its examples follow the demo agency's made-up policy, so check every requirement against your own. \"Rewrite\" can do a first pass: ask it to follow your policy, forms and procedures."];
  const policy: string[] = [];
  const law: string[] = [];
  const blocks: Block[] = [];
  for (const block of lesson.blocks) {
    if (block.type === "authority" && block.sourceId && !usable.has(`${block.kind}:${short(block.sourceId)}`)) {
      notes.push(`Left out a block that showed ${nameOf(`${block.kind}:${short(block.sourceId)}`)}, which isn't law your agency uses. Add your own in its place.`);
      continue;
    }
    const changed = mapCitable(block, (text) => {
      const { text: kept, dropped } = keepCitations(text, usable);
      for (const ref of dropped) (ref.startsWith("policy:") ? policy : law).push(nameOf(ref));
      return kept;
    });
    const name = block.title ? `"${block.title}"` : "One block";
    if (changed.type === "form_walkthrough" || changed.type === "form_practice") {
      if (changed.formId) notes.push(`${name} uses the demo agency's ${nameOf(`form:${short(changed.formId)}`)}. Choose one of your forms. Answers are kept for cells that have the same key.`);
      blocks.push({ ...changed, formId: "", formVersionId: "" });
    } else if (changed.type === "procedure") {
      if (changed.procedureId) notes.push(`${name} shows the demo agency's procedure "${nameOf(`procedure:${short(changed.procedureId)}`)}". Choose one of yours.`);
      blocks.push({ ...changed, procedureId: "" });
    } else blocks.push(changed);
  }
  if (policy.length) notes.push(`Removed citations of the demo agency's documents: ${listed(policy)}. Cite yours where the text still holds.`);
  if (law.length) notes.push(`Removed citations of law your agency doesn't use: ${listed(law)}. Check that the text there is right for your state.`);
  return { content: tidyContent({ blocks, keys: lesson.keys }), notes: notes.map((n) => n.slice(0, 2_000)).slice(0, 60) };
}
