import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractText } from "@/lib/ingest/extract";
import { cleanTopics, lawQuoteFinder, toDegrees, toElements } from "./analysis";
import { joinOpinions, opinionHtmlToText } from "./opinion-text";
import { buildOutline, filterSections, sectionsUnder } from "./outline";
import { parseStatutes } from "./parse-statutes";
import type { SectionListing } from "./types";

const STATUTE = `(1) A person commits assault if the person knowingly causes bodily injury to another.
(2) Assault is a class B misdemeanor, except that it is a class A misdemeanor if the injury is
substantial.`;

describe("drafted elements", () => {
  it("marks quotes that really are in the statute, even single words and across line breaks", () => {
    const found = lawQuoteFinder(STATUTE);
    expect(found("knowingly")).toBe(true);
    expect(found("class A misdemeanor if the injury is substantial")).toBe(true);
    expect(found("commits assault … bodily injury")).toBe(true);
    expect(found("recklessly")).toBe(false);
    expect(found("")).toBe(false);
  });

  it("cleans what the model returns and drops empty items", () => {
    const elements = toElements([{ text: "  Acted   knowingly ", quote: "knowingly" }, { text: " ", quote: "x" }, { text: "Used a weapon", quote: "with a weapon" }], STATUTE);
    expect(elements.map(({ text, quote_verified }) => [text, quote_verified])).toEqual([
      ["Acted knowingly", true],
      ["Used a weapon", false],
    ]);
    expect(new Set(elements.map((e) => e.id)).size).toBe(2);
    const degrees = toDegrees([{ degree: "Class B misdemeanor", when: "By default", quote: "class B misdemeanor" }], STATUTE);
    expect(degrees[0]).toMatchObject({ degree: "Class B misdemeanor", quote_verified: true });
  });

  it("removes repeated topics", () => {
    expect(cleanTopics([" Frisk", "frisk", "", "Investigative  stops"])).toEqual(["Frisk", "Investigative stops"]);
  });
});

describe("opinion text", () => {
  it("turns an opinion's HTML into paragraphs without page markers", () => {
    const html = `<div><p>The <em>frisk</em> was <span class="star-pagination" number="2">*2</span>lawful under &sect;&nbsp;5.</p><blockquote>&ldquo;Specific &amp; articulable&rdquo; facts&#8212;</blockquote><script>alert(1)</script></div>`;
    expect(opinionHtmlToText(html)).toBe("The frisk was lawful under § 5.\n\n“Specific & articulable” facts—");
  });

  it("puts the main opinion first and labels each one", () => {
    const text = joinOpinions([
      { type: "040dissent", author: "Vale", text: "I would reverse." },
      { type: "020lead", author: "Okafor", text: "We affirm." },
    ]);
    expect(text).toBe("OPINION OF THE COURT (OKAFOR)\n\nWe affirm.\n\nDISSENT (VALE)\n\nI would reverse.");
    expect(joinOpinions([{ type: "010combined", author: "", text: " We affirm. " }])).toBe("We affirm.");
  });
});

describe("browsing a code", () => {
  const section = (number: string, heading: string, path: string[]): SectionListing => ({ id: number, number, citation: `Code § ${number}`, heading, path, removed_at: null });
  const sections = [
    section("1-1-101", "Definitions", ["Title 1", "Chapter 1"]),
    section("1-1-102", "Assault", ["Title 1", "Chapter 1"]),
    section("1-2-101", "Theft", ["Title 1", "Chapter 2"]),
    section("9-9-999", "Loose", []),
  ];

  it("groups sections under their chapters", () => {
    const root = buildOutline(sections);
    expect(root.total).toBe(4);
    expect(root.sections.map((s) => s.number)).toEqual(["9-9-999"]);
    expect(root.children[0].children.map((c) => [c.label, c.total])).toEqual([
      ["Chapter 1", 2],
      ["Chapter 2", 1],
    ]);
    expect(sectionsUnder(root.children[0])).toHaveLength(3);
  });

  it("filters by every word typed", () => {
    expect(filterSections(sections, "chapter 1 assault").map((s) => s.number)).toEqual(["1-1-102"]);
    expect(filterSections(sections, "  ")).toHaveLength(4);
  });
});

describe("the sample code in fixtures/law", () => {
  it("reads every section out of the PDF, with its chapter and without headers or the contents page", async () => {
    const { pages } = await extractText(new Uint8Array(readFileSync("fixtures/law/sample-criminal-code.pdf")), "application/pdf");
    const { sections } = parseStatutes(pages);
    expect(sections.map((s) => s.number)).toEqual([
      "90-5-101", "90-5-102", "90-5-103", "90-5-104", "90-5-201",
      "90-6-101", "90-6-102",
      "90-7-101", "90-7-102", "90-7-103", "90-7-104",
    ]);
    const battery = sections.find((s) => s.number === "90-5-104")!;
    expect(battery.heading).toBe("Domestic battery -- Penalties");
    expect(battery.path).toEqual(["Title 90 SAMPLE CRIMINAL CODE", "Chapter 5 OFFENSES AGAINST THE PERSON", "Part 1 Assault and Battery"]);
    expect(battery.body).toMatch(/^\(1\) A person commits domestic battery/);
    expect(sections.map((s) => s.body).join("\n")).not.toMatch(/Page \d+ of|for training only/i);
  });

  it("reads the sample ordinances, which use dots", () => {
    const { sections } = parseStatutes([{ page: null, text: readFileSync("fixtures/law/sample-city-ordinances.txt", "utf8") }]);
    expect(sections.map((s) => s.number)).toEqual(["10.04.010", "10.04.020", "10.04.030", "9.12.010", "9.12.020"]);
  });
});
