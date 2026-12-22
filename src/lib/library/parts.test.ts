import { describe, expect, it } from "vitest";
import { outline, splitParts, startsChapter, type PartChunk } from "./parts";

const chunk = (ordinal: number, content: string, heading = "H"): PartChunk => ({ ordinal, content, heading, page_from: ordinal + 1 });
const filler = "x".repeat(100);

describe("startsChapter", () => {
  it.each(["CHAPTER: 1.2.3 TITLE: SEARCHES", "SAMPLE POLICE DEPARTMENT OPERATIONS MANUAL\nCHAPTER: 42.4", "Policy 4.12 Vehicle Storage", "GENERAL ORDER 226", "CHAPTER: 1.1 Page 1 of 8"])("%s", (s) => expect(startsChapter(s)).toBe(true));
  it.each(["CHAPTER: 1.1 Page 3 of 8 Peace officer", "PURPOSE\n1. This Chapter 3 applies", "Officers shall follow Policy 4.12"])("not %s", (s) => expect(startsChapter(s)).toBe(false));
});

describe("splitParts", () => {
  it("keeps a short document whole", () => {
    expect(splitParts([chunk(0, filler), chunk(1, filler)], 1000)).toEqual([{ from: 0, to: 1, chars: 200, pageFrom: 1, pageTo: 2 }]);
    expect(splitParts([], 1000)).toEqual([]);
  });
  it("ends a part where a chapter does", () => {
    const chunks = Array.from({ length: 20 }, (_, i) => chunk(i, i === 8 ? `CHAPTER 2 ${filler}`.slice(0, 100) : filler, `H${i}`));
    expect(splitParts(chunks, 1000)[0]).toMatchObject({ from: 0, to: 7 });
  });
  it("falls back to a heading, then to the limit", () => {
    const headed = Array.from({ length: 20 }, (_, i) => chunk(i, filler, i < 9 ? "A" : "B"));
    expect(splitParts(headed, 1000)[0].to).toBe(8);
    expect(splitParts(Array.from({ length: 20 }, (_, i) => chunk(i, filler)), 1000)[0].to).toBe(9);
  });
  it("covers every section once, in order, even one longer than the limit", () => {
    const chunks = Array.from({ length: 300 }, (_, i) => chunk(i, "y".repeat(i === 50 ? 5000 : 37 + ((i * 53) % 400)), `H${i % 7}`));
    const parts = splitParts(chunks, 2000);
    expect(parts[0].from).toBe(0);
    expect(parts.at(-1)!.to).toBe(299);
    parts.slice(1).forEach((p, i) => expect(p.from).toBe(parts[i].to + 1));
  });
});

describe("outline", () => {
  it("lists where chapters start, or the headings when there are none", () => {
    const chapters = Array.from({ length: 6 }, (_, i) => [chunk(i * 2, `CHAPTER: ${i + 1}.1 TITLE: SUBJECT ${i}`), chunk(i * 2 + 1, filler)]).flat();
    expect(outline(chapters).split("\n")).toHaveLength(6);
    expect(outline([chunk(0, filler, "Arrests"), chunk(1, filler, "Arrests"), chunk(2, filler, "Towing")])).toBe("Arrests\nTowing");
  });
});
