import { describe, expect, it } from "vitest";
import { citableText, estimateMinutes, lessonContentSchema, lessonProblems, requiredBlocks, tidyContent } from "./blocks";
import { gradeKnowledge } from "./grade";
import { STARTER_MODULES, starterModule } from "./starter";

const lessons = STARTER_MODULES.flatMap((m) => m.lessons.map((l) => ({ module: m.title, ...l })));

describe("starter modules", () => {
  it("are found by key", () => {
    expect(starterModule("report-writing-basics")?.title).toBe("Report Writing Basics");
    expect(starterModule("nope")).toBeNull();
  });

  it.each(lessons.map((l) => [l.title, l] as const))("%s is a valid lesson with nothing left to fill in", (_, l) => {
    expect(lessonContentSchema.safeParse(l.content).success).toBe(true);
    expect(lessonProblems(tidyContent(l.content))).toEqual([]);
    // Something to do, so finishing it means something, and short enough for one sitting.
    expect(requiredBlocks(l.content.blocks).length).toBeGreaterThan(0);
    expect(estimateMinutes(l.content.blocks)).toBeLessThanOrEqual(20);
  });

  it("cite no law and no policy, so any agency can use them", () => {
    for (const l of lessons) expect(citableText(l.content.blocks)).not.toMatch(/\[\[/);
    for (const l of lessons) expect(l.content.blocks.some((b) => b.type === "authority" || b.type === "procedure" || b.type === "form_walkthrough" || b.type === "form_practice")).toBe(false);
  });

  it("quote their own words exactly, and their answers are among the choices", () => {
    for (const { content } of lessons) {
      for (const block of content.blocks) {
        const key = content.keys[block.id];
        if (block.type === "fix_it" && key?.type === "fix_it") for (const i of key.issues) expect(block.flawed, i.id).toContain(i.quote);
        if (block.type === "worked_example") for (const n of block.notes) expect(block.text, n.id).toContain(n.quote);
        if (block.type === "knowledge_check" && key?.type === "knowledge_check") {
          for (const q of block.questions) {
            const ids = q.choices.map((c) => c.id);
            const right = key.answers[q.id]?.correct ?? [];
            expect(right.length, q.id).toBeGreaterThan(0);
            expect(right.every((id) => ids.includes(id)), q.id).toBe(true);
            if (q.kind === "single") expect(right, q.id).toHaveLength(1);
            if (q.kind === "order") expect([...right].sort(), q.id).toEqual([...ids].sort());
          }
        }
      }
    }
  });

  it("score full marks for the right answers, after tidying shuffles the order questions", () => {
    for (const { content } of lessons) {
      const tidy = tidyContent(content);
      for (const block of tidy.blocks) {
        const key = tidy.keys[block.id];
        if (block.type !== "knowledge_check" || key?.type !== "knowledge_check") continue;
        const right = Object.fromEntries(block.questions.map((q) => [q.id, key.answers[q.id].correct]));
        expect(gradeKnowledge(block, key, right)).toMatchObject({ score: block.questions.length, max: block.questions.length });
        // Choices as shown, in the order shown, aren't already the answer to an ordering question.
        for (const q of block.questions.filter((x) => x.kind === "order")) expect(q.choices.map((c) => c.id)).not.toEqual(key.answers[q.id].correct);
      }
    }
  });

  it("use each id once in a module, so lessons copied together don't collide", () => {
    for (const m of STARTER_MODULES) {
      const ids = m.lessons.flatMap((l) => l.content.blocks.map((b) => b.id));
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
