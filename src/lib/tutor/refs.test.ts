import { describe, expect, it } from "vitest";
import { citedRefs, collectSources, linkCitations, makeRef, messageText, parseRef, refFromHref, type TutorSource } from "./refs";

const source = (ref: string, text = "text"): TutorSource => ({ ref, kind: "law", id: "x", label: ref, title: "", text, partial: true, in_training: true, warnings: [] });

describe("tutor citations", () => {
  it("makes and reads refs", () => {
    expect(makeRef("law", "3F2A9C1B-0000-4000-8000-000000000000")).toBe("law:3f2a9c1b");
    expect(parseRef("law:3f2a9c1b")).toEqual({ kind: "law", prefix: "3f2a9c1b" });
    expect(parseRef("[[case:3f2a9c1b]]")).toEqual({ kind: "case", prefix: "3f2a9c1b" });
    for (const bad of ["law:3f2a", "statute:3f2a9c1b", "law:3f2a9c1b-0000", "law:zzzzzzzz"]) expect(parseRef(bad)).toBeNull();
  });

  it("numbers citations in order of first use and links repeats to the same number", () => {
    const text = "Assault needs intent [[law:aaaaaaaa]]. Policy adds more [[policy:bbbbbbbb]][[law:aaaaaaaa]].";
    expect(citedRefs(text)).toEqual(["law:aaaaaaaa", "policy:bbbbbbbb"]);
    expect(linkCitations(text)).toBe("Assault needs intent [1](#cite-law-aaaaaaaa). Policy adds more [2](#cite-policy-bbbbbbbb)[1](#cite-law-aaaaaaaa).");
  });

  it("accepts several refs in one marker", () => {
    expect(linkCitations("Both [[law:aaaaaaaa, case:cccccccc]].")).toBe("Both [1](#cite-law-aaaaaaaa)[2](#cite-case-cccccccc).");
  });

  it("holds back a marker that is still streaming", () => {
    for (const partial of ["Done [[", "Done [[law:3f2", "Done [[law:aaaaaaaa]"]) expect(linkCitations(partial)).toBe("Done ");
  });

  it("leaves diagrams and code alone", () => {
    const text = 'See [[law:aaaaaaaa]].\n```mermaid\nflowchart TD\nA[["Sub"]] --> B\n```\nThen [[law:bbbbbbbb]].';
    expect(citedRefs(text)).toEqual(["law:aaaaaaaa", "law:bbbbbbbb"]);
    expect(linkCitations(text)).toContain('A[["Sub"]] --> B');
  });

  it("reads refs back from links and ignores every other link", () => {
    expect(refFromHref("#cite-law-aaaaaaaa")).toBe("law:aaaaaaaa");
    expect(refFromHref("https://example.com")).toBeNull();
    expect(refFromHref("#cite-law-nothex!!")).toBeNull();
    expect(refFromHref(undefined)).toBeNull();
  });

  it("collects sources from tool results, keeping the fullest copy", () => {
    const messages = [
      { parts: [{ type: "text", text: "hi" }] },
      { parts: [{ type: "tool-search_law", output: { sources: [source("law:aaaaaaaa", "short"), { nonsense: true }] } }] },
      { parts: [{ type: "tool-read_source", output: { sources: [source("law:aaaaaaaa", "the full text")] } }, { type: "tool-search_law", state: "input-available" }] },
    ];
    const found = collectSources(messages);
    expect([...found.keys()]).toEqual(["law:aaaaaaaa"]);
    expect(found.get("law:aaaaaaaa")?.text).toBe("the full text");
  });

  it("joins a message's text without its tool calls", () => {
    expect(messageText({ parts: [{ type: "text", text: "One" }, { type: "tool-search_law" }, { type: "text", text: "Two" }] })).toBe("One\n\nTwo");
  });
});
