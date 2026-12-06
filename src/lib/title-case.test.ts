import { describe, expect, it } from "vitest";
import { titleCase } from "./title-case";

describe("titleCase", () => {
  it("capitalizes the main words and leaves the small ones", () => {
    expect(titleCase("Legal analysis")).toBe("Legal Analysis");
    expect(titleCase("Forms that weren't needed")).toBe("Forms That Weren't Needed");
    expect(titleCase("what the law and policy call for")).toBe("What the Law and Policy Call For");
    expect(titleCase("statutes in the training set")).toBe("Statutes in the Training Set");
  });

  it("keeps words that already have capitals", () => {
    expect(titleCase("Pair trainees with FTOs")).toBe("Pair Trainees with FTOs");
    expect(titleCase("AI use")).toBe("AI Use");
  });
});
