import { describe, expect, it } from "vitest";
import { safeNext, slugify } from "./url";

describe("safeNext", () => {
  it("keeps same-origin relative paths", () => {
    expect(safeNext("/a/springfield/learn")).toBe("/a/springfield/learn");
    expect(safeNext("/a/x?tab=1#top")).toBe("/a/x?tab=1#top");
  });

  it("rejects anything that could leave the site", () => {
    for (const bad of [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "javascript:alert(1)",
      "evil",
      "/a\u0000b",
      "",
    ]) {
      expect(safeNext(bad)).toBe("/select-agency");
    }
  });

  it("falls back for non-strings", () => {
    expect(safeNext(null)).toBe("/select-agency");
    expect(safeNext(undefined, "/login")).toBe("/login");
    expect(safeNext(42)).toBe("/select-agency");
  });
});

describe("slugify", () => {
  const slugRule = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;

  it("produces slugs the database accepts", () => {
    for (const name of [
      "Springfield Police Department",
      "  St. George PD  ",
      "Cañon City Police",
      "Office of the Sheriff — County #7",
      "A".repeat(80),
      "x-".repeat(40),
    ]) {
      expect(slugify(name)).toMatch(slugRule);
    }
  });

  it("is readable", () => {
    expect(slugify("Springfield Police Department")).toBe("springfield-police-department");
    expect(slugify("Cañon City Police")).toBe("canon-city-police");
  });
});
