import { describe, expect, it } from "vitest";
import { checkDetails, describeDetails, detailsSample, isFileTitle, titleFromFileName } from "./document-details";

const none = { date: "", written: "" };

describe("titleFromFileName", () => {
  it.each([
    ["GO 226 Traffic Citations and Arrests_202506121249389703.pdf", "GO 226 Traffic Citations and Arrests"],
    ["use_of_force.docx", "use of force"],
    ["Policy 4.12.pdf", "Policy 4.12"],
    ["General Order 2025.pdf", "General Order 2025"],
    ["202506121249389703.pdf", "202506121249389703"],
  ])("%s", (file, title) => expect(titleFromFileName(file)).toBe(title));

  it("knows a title someone typed from one the file gave", () => {
    const file = "GO 226 Arrests_202506121249389703.pdf";
    expect(isFileTitle("GO 226 Arrests", file)).toBe(true);
    expect(isFileTitle("GO 226 Arrests_202506121249389703", file)).toBe(true);
    expect(isFileTitle("Traffic Arrests", file)).toBe(false);
  });
});

describe("detailsSample", () => {
  it("takes the first two pages and the last", () => {
    const text = detailsSample([1, 2, 3, 4, 5].map((page) => ({ page, text: `page ${page} text` })));
    expect(text).toContain("page 1 text");
    expect(text).toContain("page 2 text");
    expect(text).toContain("page 5 text");
    expect(text).not.toContain("page 3 text");
  });
  it("takes the start and end of a long file without pages", () => {
    const text = detailsSample([{ page: null, text: `START${"x".repeat(50_000)}END` }]);
    expect(text.length).toBeLessThan(13_000);
    expect(text).toMatch(/^START[^]*END$/);
  });
});

describe("checkDetails", () => {
  const text = "GENERAL ORDER 226\nEffective Date:   June 12, 2025\nRevised 1/4/26   Rev. 3";

  it("keeps what the document says", () => {
    const found = { title: "GO 226  Traffic Citations", version: "Rev. 3", effective: { date: "2025-06-12", written: "June 12, 2025" }, revised: { date: "2026-01-04", written: "1/4/26" } };
    expect(checkDetails(found, text)).toEqual({ title: "GO 226 Traffic Citations", versionLabel: "Rev. 3", effectiveOn: "2025-06-12", revisedOn: "2026-01-04" });
  });
  it("drops dates and versions that aren't in it, or that don't match how they're written", () => {
    const found = { title: "", version: "Rev. 9", effective: { date: "2024-06-12", written: "June 12, 2024" }, revised: { date: "2031-01-04", written: "June 12, 2025" } };
    expect(checkDetails(found, text)).toEqual({ title: null, versionLabel: "", effectiveOn: null, revisedOn: null });
  });
  it("drops a date that isn't one", () => {
    expect(checkDetails({ title: "", version: "", effective: { date: "2025-02-31", written: "June 12, 2025" }, revised: none }, text).effectiveOn).toBeNull();
  });
});

describe("describeDetails", () => {
  it("says only what's known", () => {
    expect(describeDetails({ version_label: "Rev. 3", effective_on: "2025-06-12", revised_on: null })).toBe("Rev. 3 · Effective Jun 12, 2025");
    expect(describeDetails({ version_label: "", effective_on: null, revised_on: null })).toBe("");
  });
});
