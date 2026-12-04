import "server-only";
import { searchDocuments } from "@/lib/ingest/ingest";
import { COACH_RULES, askCoach, inTag, type Coaching } from "@/lib/learn/coach";
import { keepCitations } from "@/lib/tutor/refs";
import { TASK_LABELS, type Scenario } from "./content";
import { passages, placeComments, prereviewSchema } from "./prereview";
import type { Names } from "./review";
import type { NewComment } from "./types";
import type { Work } from "./work";

const SYSTEM = `You read a police trainee's handed-in work before their field training officer (FTO) does, in their agency's training platform. The FTO scores it. You point out what deserves attention, as short comments to the trainee. The FTO keeps, changes or drops each one.

Comment on:
- Anything the trainee wrote that the facts contradict, or that isn't in the facts.
- Places where the report, the forms and the explanations disagree with each other: a name, time, number or amount that differs. Say where both are.
- A fact that matters and is missing where it belongs, or a conclusion with no facts behind it.
- Something that goes against the agency's standards or the guide.
- Writing that would confuse a reader, or that the standards rule out.
- At most two things done well that are worth doing again (category "praise").

Whether a statute, form, cell or step is the right one is checked separately, so leave that alone unless two parts of the work disagree.

Write at most 8 comments, the most important first. None is fine when the work is good. Say one thing in each, and nothing twice.
- passage: the number of the passage it's about.
- quote: 3 to 25 words copied exactly from that passage, as few as show the problem. Empty when something is missing or it's about the whole passage.
- comment: one or two sentences to the trainee as "you". They may get the work back to fix, so say what to look at again, where, and why. Never give the right answer, and don't write it for them.
${COACH_RULES}`;

/** Asks AI to read the work over for the reviewer. Throws CoachUnavailable. */
export async function readOver(c: Coaching, { scenario, facts, work, names }: { scenario: Scenario; facts: string; work: Work; names: Names }): Promise<NewComment[]> {
  const given = passages(scenario.content.tasks, work, names);
  if (!given.some((p) => p.quotable)) return [];
  const about = scenario.content.tasks.map((t) => t.title || TASK_LABELS[t.type]).join(" ");
  const { hits } = await searchDocuments(c.supabase, c.agency, c.userId, `report writing standards and procedure ${about}`.slice(0, 300), { count: 4 });
  const output = await askCoach(c, {
    system: SYSTEM,
    schema: prereviewSchema,
    prompt: [
      inTag("facts", facts),
      inTag("guide", keepCitations(scenario.keys.guide, new Set()).text),
      inTag("agency_standards", hits.map((h) => `${h.document_title}${h.heading ? ` › ${h.heading}` : ""}\n${h.content}`).join("\n\n")),
      ...given.map((p, i) => `Passage ${i + 1}: ${p.label}\n${inTag("trainee_wrote", p.text)}`),
    ].join("\n\n"),
  });
  return placeComments(given, output);
}
