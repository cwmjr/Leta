import { describe, expect, it } from "vitest";
import { caseCitationKey, findCaseCitations, findSectionNumbers, formatCitation, numberKey, numberPatternFrom, parseCitationList } from "./citations";
import { StatuteParseError, parseStatutes, splitHeading } from "./parse-statutes";

// Every statute below is invented. Only the numbering and layout follow real codes.
const text = (s: string) => [{ page: null, text: s }];

describe("section number keys", () => {
  it("treats different ways of writing a section as the same", () => {
    for (const s of ["76-5-102", "§ 76-5-102", "Sec. 76-5-102.", "Section 76-5-102(1)(a)", "76‑5‑102", "  76-5-102 "]) {
      expect(numberKey(s)).toBe("76-5-102");
    }
    expect(numberKey("13A-6-132")).toBe("13a-6-132");
  });

  it("finds section numbers in a question", () => {
    expect(findSectionNumbers("Does 76-5-102.5(2) apply, or § 76-6-206?")).toEqual(["76-5-102.5", "76-6-206"]);
    expect(findSectionNumbers("PC 273.5 versus section 240")).toEqual(["273.5", "240"]);
    expect(findSectionNumbers("720 ILCS 5/12-3 and 2C:12-1")).toEqual(["5/12-3", "2c:12-1"]);
    expect(findSectionNumbers("I arrested 2 people at 5")).toEqual([]);
  });

  it("builds a pattern from an example", () => {
    const re = new RegExp(`^${numberPatternFrom("76-5-102")}$`);
    for (const ok of ["76-5-102", "76-10-1801", "76-5-102.5", "13A-6-132"]) expect(ok).toMatch(re);
    for (const no of ["76-5", "76.5.102", "102"]) expect(no).not.toMatch(re);
    expect(numberPatternFrom("not a number")).toBeNull();
  });

  it("reads a pasted list and says what it couldn't read", () => {
    expect(parseCitationList("76-5-102, 76-5-103; § 76-6-206\nUtah Code 41-6a-502\nassault")).toEqual({
      keys: ["76-5-102", "76-5-103", "76-6-206", "41-6a-502"],
      unreadable: ["assault"],
    });
    expect(parseCitationList("240, 242").keys).toEqual(["240", "242"]);
  });

  it("formats citations", () => {
    expect(formatCitation("Utah Code §", "76-5-102")).toBe("Utah Code § 76-5-102");
    expect(formatCitation("", "10.04.020")).toBe("10.04.020");
  });
});

describe("case citations", () => {
  it("matches reporter citations however they're punctuated", () => {
    expect(caseCitationKey("392 U.S. 1, 30 (1968)")).toBe("392 us 1");
    expect(caseCitationKey("392 US 1")).toBe("392 us 1");
    expect(caseCitationKey("2010 UT 12")).toBe("2010 ut 12");
    expect(caseCitationKey("")).toBe("");
    expect(findCaseCitations("Compare 490 U.S. 386 with 392 U.S. 1.")).toEqual(["490 us 386", "392 us 1"]);
  });
});

describe("reading a code", () => {
  it("reads a dash-numbered code with a hierarchy and a contents page", () => {
    const { sections, empty } = parseStatutes(
      text(`TITLE 76 SAMPLE CRIMINAL CODE
CHAPTER 5
OFFENSES AGAINST THE INDIVIDUAL
76-5-101. Definitions ........ 2
76-5-102. Assault -- Penalties ........ 2

Chapter 5. Offenses Against the Individual
Part 1 Assault and Related Offenses
76-5-101. Definitions.
As used in this part, "bodily injury" means physical pain or illness.

76-5-102. Assault -- Penalties.
(1) An actor commits assault if the actor attempts, with unlawful force, to do bodily injury to another under Section
76-5-101 or as provided in
76-5-102.5(1).
(2) A violation of Subsection (1) is a class B misdemeanor.
76-5-102.5 Assault by a prisoner -- Definitions --
Penalties.
(1) A prisoner who commits assault is guilty of a third degree felony.
Part 2 Other Offenses
76-5-201. Stalking.
(1) A person may not stalk another.`),
    );
    expect(sections.map((s) => s.number)).toEqual(["76-5-101", "76-5-102", "76-5-102.5", "76-5-201"]);
    expect(empty).toBe(2);
    expect(sections[1]).toMatchObject({ heading: "Assault -- Penalties", ordinal: 1 });
    expect(sections[1].body).toContain("76-5-102.5(1).");
    expect(sections[1].body).toContain("class B misdemeanor");
    expect(sections[1].path).toEqual(["Title 76 SAMPLE CRIMINAL CODE", "Chapter 5 Offenses Against the Individual", "Part 1 Assault and Related Offenses"]);
    expect(sections[2].heading).toBe("Assault by a prisoner -- Definitions -- Penalties");
    expect(sections[2].body).toMatch(/^\(1\) A prisoner/);
    expect(sections[3].path.at(-1)).toBe("Part 2 Other Offenses");
  });

  it("reads 'Sec. 22.01. HEADING. (a) …' with the body on the same line", () => {
    const { sections } = parseStatutes(
      text(`PENAL CODE
TITLE 5. OFFENSES AGAINST THE PERSON
CHAPTER 22. ASSAULTIVE OFFENSES
Sec. 22.01.  ASSAULT.  (a)  A person commits an offense if the person causes bodily injury to another.
(b)  An offense under this section is a Class A misdemeanor.
Sec. 22.02.  AGGRAVATED ASSAULT.  (a)  A person commits an offense if the person commits assault as defined in
Sec. 22.01 and uses a deadly weapon.`),
    );
    expect(sections.map((s) => [s.number, s.heading])).toEqual([
      ["22.01", "ASSAULT"],
      ["22.02", "AGGRAVATED ASSAULT"],
    ]);
    expect(sections[0].body).toMatch(/^\(a\) A person commits an offense/);
    expect(sections[1].body).toContain("Sec. 22.01 and uses a deadly weapon.");
    expect(sections[0].path).toEqual(["Title 5 OFFENSES AGAINST THE PERSON", "Chapter 22 ASSAULTIVE OFFENSES"]);
  });

  it("reads bare numbers from an example, with no headings", () => {
    const code = `240. An assault is an unlawful attempt, coupled with a present ability, to injure another person.
241. (a) An assault is punishable by a fine not exceeding 1000 dollars.
243.4. Any person who touches another against their will is guilty of an offense.`;
    const { sections } = parseStatutes(text(code), { sectionExample: "240" });
    expect(sections.map((s) => s.number)).toEqual(["240", "241", "243.4"]);
    expect(sections[0].heading).toBe("");
    expect(sections[0].body).toMatch(/^An assault is an unlawful attempt/);
  });

  it("reads § numbers with the heading on the next line", () => {
    const { sections } = parseStatutes(
      text(`§ 18.2-57
Assault and battery
A. Any person who commits a simple assault is guilty of a Class 1 misdemeanor.
§ 18.2-57.2
Assault against a family member
A. Any person who commits an assault against a family member is guilty of a Class 1 misdemeanor.`),
    );
    expect(sections.map((s) => [s.number, s.heading])).toEqual([
      ["18.2-57", "Assault and battery"],
      ["18.2-57.2", "Assault against a family member"],
    ]);
  });

  it("drops running headers but keeps section numbers that sit alone on a line", () => {
    const page = (n: number, number: string, body: string) => ({ page: n, text: `Sample Code Title 9\n${number}\n${body}\nPage ${n} of 3` });
    const { sections } = parseStatutes([
      page(1, "9-1-101", "Purpose\n(1) This title governs training."),
      page(2, "9-1-102", "Scope\n(1) This title applies to all officers."),
      page(3, "9-1-103", "Penalties\n(1) A violation is an infraction."),
    ]);
    expect(sections.map((s) => s.number)).toEqual(["9-1-101", "9-1-102", "9-1-103"]);
    expect(sections.map((s) => s.body).join(" ")).not.toMatch(/Page \d|Sample Code/);
  });

  it("explains what to do when it can't read the file", () => {
    expect(() => parseStatutes(text("A policy with no numbered sections.\nAnother paragraph."))).toThrow(StatuteParseError);
    expect(() => parseStatutes(text("76-5-101. Definitions\n76-5-102. Assault"))).toThrow(/table of contents/);
    expect(() => parseStatutes(text("76-5-101. Definitions.\nText here."), { sectionExample: "22.01" })).toThrow(/no sections numbered like/);
    expect(() => parseStatutes(text("x"), { sectionExample: "abc" })).toThrow(/doesn't look like a section number/);
  });

  it("separates headings from sentences", () => {
    expect(splitHeading("Assault -- Penalties.")).toMatchObject({ heading: "Assault -- Penalties", body: "" });
    expect(splitHeading("An assault is an unlawful attempt.")).toMatchObject({ heading: "", body: "An assault is an unlawful attempt." });
    expect(splitHeading("Crimes against U.S. mail. (a) Text")).toMatchObject({ heading: "Crimes against U.S. mail", body: "(a) Text" });
  });
});

describe("numbering seen in real codes", () => {
  it("reads whole and decimal numbers side by side, as in the Louisiana Revised Statutes", () => {
    const text = [
      "TITLE 14. CRIMINAL LAW", "", "§1. Method of citation", "This Chapter shall be known as the Criminal Code.", "", "§14. Insanity", "The offender is exempt from criminal responsibility.", "",
      "§30.1. Second degree murder", "A. Second degree murder is the killing of a human being.", "Acts 1973, No. 111, §1; Acts 2006, No. 53, §1.", "", "§35. Simple battery", "A. Simple battery is a battery.", "",
      "§35.3. Domestic abuse battery", "A. Domestic abuse battery is the intentional use of force.",
    ].join("\n");
    const { sections } = parseStatutes([{ page: null, text }]);
    expect(sections.map((s) => s.number)).toEqual(["1", "14", "30.1", "35", "35.3"]);
    expect(sections[2].body).toContain("Acts 2006, No. 53, §1.");
  });

  it("reads title:section numbers and leaves the page footers out, as in the Baton Rouge code", () => {
    const pages = [1, 2, 3, 4].map((n) => ({ page: n, text: `Sec. 13:${n}0${n}. - Offense ${n}.\nIt shall be unlawful to do thing ${"abcd"[n - 1]}.\nSupp. No. 142     CD13:${n}` }));
    const { sections } = parseStatutes(pages);
    expect(sections.map((s) => s.number)).toEqual(["13:101", "13:202", "13:303", "13:404"]);
    expect(sections.map((s) => s.body).join(" ")).not.toContain("Supp.");
  });
});

describe("a whole ordinance book, as the Baton Rouge one is printed", () => {
  const law = (n: number) => `Sec. 9:${n}. Rule ${n} for the licensing of trades and\noccupations of kind ${n}.\nFor anyone doing thing ${n} it shall be unlaw-\nful to do thing ${n} without a permit. It is unlawful otherwise.`;
  const contents = ["TITLE 9", "TRADES AND", "OCCUPATIONS*", ...Array.from({ length: 27 }, (_, i) => `Sec. 9:${i + 1}. Rule ${i + 1}.`), "Sec. 9:28. Reserved.", "Sec. 9:29. Lost rule.", "*Cross references—Police department, § 4:1 et seq."].join("\n");
  const body = Array.from({ length: 27 }, (_, i) => ({ page: i + 2, text: `${law(i + 1)}\n§ 9:${i + 1} LICENSING AND REGULATION OF TRADES\n13${i}.2Supp. No. 79` }));
  const back = [
    { page: 40, text: "STATUTORY REFERENCE TABLE\n2:341\n56:701 Tit. 14, Ch. 3" },
    { page: 41, text: `CODE INDEX\nWILD ANIMALS\n${"Exotic animals . . . . 9:3\n".repeat(9_000)}` },
  ];
  const { sections, notFound } = parseStatutes([{ page: 1, text: contents }, ...body, ...back]);

  it("finds every section and nothing in the tables and index after them", () => {
    expect(sections.map((s) => s.number)).toEqual(Array.from({ length: 27 }, (_, i) => `9:${i + 1}`));
    expect(sections[26].body).toBe("For anyone doing thing 27 it shall be unlawful to do thing 27 without a permit. It is unlawful otherwise.");
  });
  it("puts headings and titles that run over a line back together", () => {
    expect(sections[0].heading).toBe("Rule 1 for the licensing of trades and occupations of kind 1");
    expect(sections[0].path).toEqual(["Title 9 TRADES AND OCCUPATIONS"]);
  });
  it("names what the contents list but the book doesn't have", () => expect(notFound).toEqual(["9:29"]));
});
