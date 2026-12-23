import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MAX_TOKENS, chunkDocument, cleanLines, headingLevel, joinChunks } from "./chunk";
import { extractText, textFromPdfItems } from "./extract";
import { estimateCostUsd, roughTokens } from "@/lib/ai/models";

describe("headingLevel", () => {
  it.each([
    ["CHAPTER 4 VEHICLES", 1],
    ["4.12 Vehicle Storage and Impound", 2],
    ["4.12.3 Inventory", 3],
    ["Section 7 Use of Force", 1],
    ["Policy 4.12", 1],
    ["PURPOSE", 1],
    ["1 PURPOSE AND SCOPE", 1],
  ])("%s is a level-%i heading", (line, level) => {
    expect(headingLevel(line)).toBe(level);
  });

  it.each([
    "1. Notify dispatch of the tow and the reason for it.",
    "1 Notify dispatch",
    "Officers shall store a vehicle when the driver is arrested.",
    "4.12.3 the officer shall list every item of value found in the vehicle during the inventory",
    "OK",
  ])("%s is not a heading", (line) => {
    expect(headingLevel(line)).toBeNull();
  });
});

describe("cleanLines", () => {
  it("drops running headers, footers and page numbers", () => {
    const page = (n: number, body: string) => ({
      page: n,
      text: `Sample PD Policy Manual\n${body}\nPage ${n} of 4`,
    });
    const lines = cleanLines([page(1, "One"), page(2, "Two"), page(3, "Three"), page(4, "4")]);
    expect(lines.map((l) => l.text)).toEqual(["One", "Two", "Three"]);
  });
});

describe("chunkDocument", () => {
  it("starts a section at each heading and keeps the heading path", () => {
    const chunks = chunkDocument([
      {
        page: 1,
        text: "CHAPTER 4 VEHICLES\n4.12 Vehicle Storage\n4.12.1 Purpose\nThis policy covers storage.\n4.12.2 Inventory\nList every item.",
      },
      { page: 2, text: "Items are listed on Form SC-0000.\nCHAPTER 5 DOMESTIC VIOLENCE\nArrest is required." },
    ]);
    expect(chunks.map((c) => c.heading)).toEqual([
      "CHAPTER 4 VEHICLES › 4.12 Vehicle Storage › 4.12.1 Purpose",
      "CHAPTER 4 VEHICLES › 4.12 Vehicle Storage › 4.12.2 Inventory",
      "CHAPTER 5 DOMESTIC VIOLENCE",
    ]);
    expect(chunks[1]).toMatchObject({ pageFrom: 1, pageTo: 2 });
    expect(chunks[1].content).toBe("4.12.2 Inventory\nList every item.\nItems are listed on Form SC-0000.");
  });

  it("keeps every section under the size limit and loses no text", () => {
    const sentence = "The officer shall document every item found during the inventory search. ";
    const text = Array.from({ length: 12 }, (_, i) => `${sentence.repeat(20)}\n${i % 3 === 0 ? "\n" : ""}`).join("");
    const chunks = chunkDocument([{ page: null, text }]);
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) expect(c.tokenCount).toBeLessThanOrEqual(MAX_TOKENS);
    const squash = (s: string) => s.replace(/\s+/g, " ").trim();
    expect(squash(joinChunks(chunks))).toBe(squash(text));
  });

  it("returns nothing for an empty document", () => {
    expect(chunkDocument([{ page: 1, text: "  \n\n " }])).toEqual([]);
  });
});

describe("textFromPdfItems", () => {
  it("adds line breaks between lines and spaces across visible gaps", () => {
    const item = (str: string, x: number, y: number, width: number) => ({
      str,
      transform: [10, 0, 0, 10, x, y],
      width,
      height: 10,
      hasEOL: false,
    });
    expect(textFromPdfItems([item("Vehicle", 0, 100, 35), item("Storage", 40, 100, 35), item("Next line", 0, 80, 40)])).toBe(
      "Vehicle Storage\nNext line",
    );
  });

  it("keeps a scanned line together when every word is marked as the end of one", () => {
    const word = (str: string, x: number, y: number, width: number) => ({ str, transform: [10, 0, 0, 10, x, y], width, height: 10, hasEOL: true });
    const line = [word("Sec.", 45, 680, 19), word("", 71, 680.1, 0), word("13:103.", 71, 680.1, 32), word("Disturbing", 109, 680.4, 58)];
    expect(textFromPdfItems([...line, word("(a)", 55, 662, 10), word("Other column", 320, 662, 60)])).toBe("Sec. 13:103. Disturbing\n(a)\nOther column\n");
  });
});

describe("indexing the sample policy manual", () => {
  it("reads the PDF, drops the running header and footer, and splits it by heading", async () => {
    const { pages, pageCount } = await extractText(
      new Uint8Array(readFileSync("fixtures/documents/sample-policy-manual.pdf")),
      "application/pdf",
    );
    expect(pageCount).toBe(3);
    const chunks = chunkDocument(pages);
    const all = joinChunks(chunks);
    expect(all).not.toContain("Policy Manual (fictional, for training only)");
    expect(all).not.toMatch(/Page \d of 3/);
    expect(all).toContain("The time of tow is the time the tow truck takes control of the vehicle");

    const documentation = chunks.find((c) => c.heading.endsWith("4.12.4 Documentation"));
    expect(documentation?.heading).toBe("CHAPTER 4 VEHICLES › 4.12 Vehicle Storage and Impound › 4.12.4 Documentation");
    expect(documentation?.pageFrom).toBe(1);
    const procedure = chunks.find((c) => c.heading.endsWith("4.12.5 Procedure"));
    expect(procedure).toMatchObject({ pageFrom: 1, pageTo: 1 });
    const victimNotice = chunks.find((c) => c.heading.endsWith("5.3.2 Victim Notice"));
    expect(victimNotice?.content).toContain("Victim Rights Notice (Form VRN-1)");
    expect(victimNotice?.pageFrom).toBe(2);
  });

  it("reads printed text from a flat PDF and rejects a file with no text", async () => {
    const flat = await extractText(new Uint8Array(readFileSync("fixtures/forms/sample-storage-form-flat.pdf")), "application/pdf");
    expect(flat.pages[0].text).toContain("VEHICLE STORAGE / IMPOUND REPORT");
    await expect(extractText(new TextEncoder().encode("   "), "text/plain")).rejects.toThrow("no text");
  });

  it("says so when the PDF itself is damaged", async () => {
    await expect(extractText(new TextEncoder().encode("not a pdf"), "application/pdf")).rejects.toThrow("damaged");
  });
});

describe("cost estimates", () => {
  it("prices Opus 5.5 tokens and counts cached input at the cache rate", () => {
    expect(estimateCostUsd("anthropic/claude-opus-5.5", { inputTokens: 1_000_000, outputTokens: 100_000 })).toBeCloseTo(6, 6);
    expect(estimateCostUsd("anthropic/claude-opus-5.5", { inputTokens: 1_000_000, cacheReadTokens: 1_000_000 })).toBeCloseTo(0.2, 6);
    expect(estimateCostUsd("openai/text-embedding-3-small", { inputTokens: 70_000 })).toBeCloseTo(0.0014, 6);
    expect(roughTokens("abcdefgh")).toBe(2);
  });
});
