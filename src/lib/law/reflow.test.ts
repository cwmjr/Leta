import { describe, expect, it } from "vitest";
import { reflow } from "./reflow";

describe("rejoining printed lines", () => {
  it("joins wrapped lines and keeps subsections apart", () => {
    const printed = [
      "(1) A person commits battery if the person intentionally uses unlawful physical",
      "force against another and:",
      "(a) causes bodily injury; or",
      "(b) impedes the breathing of the other person by applying pressure to the neck or",
      "obstructing the nose or mouth.",
      "(2) A violation is a misdemeanor.",
    ].join("\n");
    expect(reflow(printed)).toEqual([
      "(1) A person commits battery if the person intentionally uses unlawful physical force against another and:",
      "(a) causes bodily injury; or",
      "(b) impedes the breathing of the other person by applying pressure to the neck or obstructing the nose or mouth.",
      "(2) A violation is a misdemeanor.",
    ]);
  });

  it("starts a new paragraph after a blank line or a sentence that ends early", () => {
    const printed = [
      "The officer saw the man try the handle of the closed store twice before he walked",
      "away. The stop was lawful.",
      "The frisk was not. The officer gave no reason to believe that the man was armed or",
      "dangerous.",
      "",
      "We affirm.",
    ].join("\n");
    expect(reflow(printed)).toEqual([
      "The officer saw the man try the handle of the closed store twice before he walked away. The stop was lawful.",
      "The frisk was not. The officer gave no reason to believe that the man was armed or dangerous.",
      "We affirm.",
    ]);
  });

  it("joins a sentence split by a page break", () => {
    const printed = ["(2) It is a class A misdemeanor, except that it is a third degree", "", "felony after a conviction.", "", "This act takes effect in May."].join("\n");
    expect(reflow(printed)).toEqual([
      "(2) It is a class A misdemeanor, except that it is a third degree felony after a conviction.",
      "This act takes effect in May.",
    ]);
  });

  it("keeps a hyphen at the end of a printed line", () => {
    expect(reflow("The person acted in self-\ndefense during the fight.")).toEqual(["The person acted in self-defense during the fight."]);
  });

  it("leaves text that already has one paragraph per line", () => {
    const long = "word ".repeat(60).trim();
    expect(reflow(`${long}\nShort one\n\n${long}`)).toEqual([long, "Short one", long]);
  });
});
