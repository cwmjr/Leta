import { describe, expect, it } from "vitest";
import { linesFor, parseInviteList } from "./invite-list";

describe("parseInviteList", () => {
  it("reads a name and email per line, whatever separates them", () => {
    const { people, problems } = parseInviteList(
      ["Jordan Smith, jordan.smith@springfield.gov", "Sam Lee <Sam.Lee@Springfield.gov>", "Alex Kim;alex@example.org", "riley@example.org\tRiley Ortiz"].join("\n"),
    );
    expect(problems).toEqual([]);
    expect(people).toEqual([
      { line: 1, name: "Jordan Smith", email: "jordan.smith@springfield.gov", badge: null },
      { line: 2, name: "Sam Lee", email: "sam.lee@springfield.gov", badge: null },
      { line: 3, name: "Alex Kim", email: "alex@example.org", badge: null },
      { line: 4, name: "Riley Ortiz", email: "riley@example.org", badge: null },
    ]);
  });

  it("takes columns pasted from a spreadsheet, with badge or cadet numbers", () => {
    const { people } = parseInviteList("Name\tEmail\tCadet #\nJordan Smith\tjordan@example.org\tC-104\nSam Lee\tsam@example.org\t#55\nAlex Kim\talex@example.org\t1234");
    expect(people.map((p) => [p.name, p.badge])).toEqual([
      ["Jordan Smith", "C-104"],
      ["Sam Lee", "55"],
      ["Alex Kim", "1234"],
    ]);
  });

  it("skips blank lines and a header row, and lets the name be left out", () => {
    const { people, problems } = parseInviteList("\nName, Email\n\n  pat@example.org  \n");
    expect(problems).toEqual([]);
    expect(people).toEqual([{ line: 4, name: "", email: "pat@example.org", badge: null }]);
  });

  it("says which lines can't be used, and why", () => {
    const { people, problems } = parseInviteList(
      ["Jordan Smith", "Sam Lee sam@example.org alex@example.org", "Pat pat@localhost", "Riley riley@example.org.", "Riley again, RILEY@example.org"].join("\n"),
    );
    expect(people).toEqual([{ line: 4, name: "Riley", email: "riley@example.org", badge: null }]);
    expect(problems.map((p) => [p.line, p.message])).toEqual([
      [1, "There's no email address on this line."],
      [2, "There's more than one email address. Put each person on a line of their own."],
      [3, `"pat@localhost" isn't a whole email address.`],
      [5, "Line 4 has the same email."],
    ]);
  });

  it("doesn't mistake a name with a number in it for a badge when it's one field", () => {
    expect(parseInviteList("John Smith 3rd, john@example.org").people[0]).toMatchObject({ name: "John Smith 3rd", badge: null });
  });
});

describe("linesFor", () => {
  it("gives back the lines of the people asked for, as they were typed", () => {
    const text = "Jordan Smith, jordan@example.org\nNo email here\nSam Lee, sam@example.org";
    const { people } = parseInviteList(text);
    expect(linesFor(text, people, ["sam@example.org"])).toBe("Sam Lee, sam@example.org");
  });
});
