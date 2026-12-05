import { expect, it } from "vitest";
import { reportCriterion, reportSection } from "./content";
import { REPORT_TEMPLATES } from "./report-templates";

it("templates fit the report type editor and the database", () => {
  expect(new Set(REPORT_TEMPLATES.map((t) => t.id)).size).toBe(REPORT_TEMPLATES.length);
  expect(new Set(REPORT_TEMPLATES.map((t) => t.name)).size).toBe(REPORT_TEMPLATES.length);
  for (const t of REPORT_TEMPLATES) {
    expect(t.name.length).toBeLessThanOrEqual(120);
    expect(t.sections.length, t.name).toBeGreaterThan(0);
    expect(t.criteria.length, t.name).toBeGreaterThan(0);
    for (const list of [t.sections, t.criteria]) expect(new Set(list.map((x) => x.id)).size, t.name).toBe(list.length);
    for (const s of t.sections) expect(reportSection.safeParse(s).success, `${t.name}: ${s.title}`).toBe(true);
    for (const c of t.criteria) expect(reportCriterion.safeParse(c).success, `${t.name}: ${c.title}`).toBe(true);
    expect(t.sections.some((s) => s.required)).toBe(true);
    // Writing can be good without the report being any use.
    const points = t.criteria.reduce((n, c) => n + c.points, 0);
    for (const c of t.criteria.filter((x) => x.id === "writing")) expect(c.points / points).toBeLessThanOrEqual(0.25);
  }
});
