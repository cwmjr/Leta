import { describe, expect, it } from "vitest";
import { lawDetails, splitWarning } from "./law-details";

const home = { state: "LA", county: "East Baton Rouge", city: "Baton Rouge" };
const text = "CODE OF ORDINANCES\nCity of Baton Rouge and Parish of East Baton Rouge, Louisiana\nSupplement 142\nCurrent through August 13, 2026";
const found = {
  title: "Baton Rouge Code of Ordinances", level: "municipal" as const, state: "la", county: "East Baton Rouge", city: "Baton Rouge", citation: "Baton Rouge Code §",
  version: "Supplement 142", current_through: { date: "2026-08-13", written: "August 13, 2026" },
};

describe("lawDetails", () => {
  it("keeps what the book says about itself", () => {
    expect(lawDetails(found, text, "code.pdf", home)).toEqual({
      title: "Baton Rouge Code of Ordinances", level: "municipal", jurisdiction: "LA", county: "East Baton Rouge", city: "Baton Rouge",
      citationPrefix: "Baton Rouge Code §", versionLabel: "Supplement 142", effectiveOn: "2026-08-13",
    });
  });
  it("uses the agency's own place when the file or AI doesn't say", () => {
    expect(lawDetails(null, "Sec. 1. Noise.", "Noise_ordinance.pdf", home)).toMatchObject({ title: "Noise ordinance", level: "municipal", jurisdiction: "LA", city: "Baton Rouge", county: "East Baton Rouge" });
    expect(lawDetails(null, "", "x.pdf", { ...home, city: "" })).toMatchObject({ level: "county", county: "East Baton Rouge", city: "" });
  });
  it("drops a place or date that isn't in the file", () => {
    const d = lawDetails({ ...found, city: "Denham Springs", county: "", version: "Rev. 9", current_through: { date: "2025-01-01", written: "January 1, 2025" } }, text, "code.pdf", home);
    expect(d).toMatchObject({ city: "Baton Rouge", versionLabel: "", effectiveOn: null });
  });
  it("gives another city's book that city, without the agency's county", () => {
    expect(lawDetails({ ...found, city: "Zachary", county: "" }, "City of Zachary Code", "z.pdf", home)).toMatchObject({ city: "Zachary", county: "" });
  });
  it("gives state law no local place", () => {
    expect(lawDetails({ ...found, level: "state", title: "Louisiana Revised Statutes Title 14" }, text, "t14.pdf", home)).toMatchObject({ level: "state", jurisdiction: "LA", county: "", city: "" });
  });
});

describe("splitWarning", () => {
  const s = (heading: string, length = 100) => ({ heading, body: "x".repeat(length) });
  it("is quiet about a good split", () => expect(splitWarning([s("A"), s("B"), s("C"), s("")])).toBeNull());
  it("speaks up about a bad one", () => {
    expect(splitWarning([s("A")])).toContain("few");
    expect(splitWarning([s("A"), s("B"), s("C", 70_000)])).toContain("long");
    expect(splitWarning([s("A"), s(""), s("")])).toContain("heading");
    expect(splitWarning([s("A"), s("B"), s("C")], ["3:77", "3:90"])).toContain("2 sections are in the book's contents but couldn't be found in it: 3:77, 3:90.");
  });
});
