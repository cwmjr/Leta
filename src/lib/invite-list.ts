// Turning a pasted list of people into invitations. Pure, so the dialog's preview and the server read a list the
// same way, and it can be unit-tested.

/** One person to invite, and the line of the list they came from. */
export type ListedPerson = { line: number; name: string; email: string; badge: string | null };
/** A line that can't be used, and why. */
export type ListProblem = { line: number; text: string; message: string };
export type ParsedList = { people: ListedPerson[]; problems: ListProblem[] };

/** The most people one list can invite. */
export const MAX_LISTED = 200;

const EMAILS = /[^\s<>"',;:()[\]]+@[^\s<>"',;:()[\]]+/g;
const VALID_EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
/** A badge or cadet number: digits, maybe after a short prefix, like 1234, C-104, #55 or PD1234. */
const ID_LIKE = /^#?[A-Za-z]{0,3}[-#]?\d[\w-]{0,30}$/;
const MAX_NAME = 120;
const MAX_BADGE = 40;

/**
 * Reads one person per line: an email, a name, and a badge or cadet number if there is one, in any order and
 * separated by commas, tabs (columns pasted from a spreadsheet) or semicolons. `Name <email>` works too.
 * A header row with no email in it, like "Name, Email", is skipped. A name can be left out: people type it when
 * they set their password.
 */
export function parseInviteList(text: string): ParsedList {
  const people: ListedPerson[] = [];
  const problems: ListProblem[] = [];
  const seen = new Map<string, number>();

  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const trimmed = raw.trim();
    if (!trimmed) return;
    const emails = trimmed.match(EMAILS) ?? [];
    if (emails.length === 0) {
      if (!/\be-?mail\b/i.test(trimmed)) problems.push({ line, text: trimmed, message: "There's no email address on this line." });
      return;
    }
    if (emails.length > 1) {
      problems.push({ line, text: trimmed, message: "There's more than one email address. Put each person on a line of their own." });
      return;
    }
    const [found = ""] = emails;
    // A sentence's full stop isn't part of the address.
    const email = found.replace(/\.+$/, "").toLowerCase();
    if (!VALID_EMAIL.test(email)) {
      problems.push({ line, text: trimmed, message: `"${found}" isn't a whole email address.` });
      return;
    }
    const earlier = seen.get(email);
    if (earlier) {
      problems.push({ line, text: trimmed, message: `Line ${earlier} has the same email.` });
      return;
    }
    seen.set(email, line);

    const fields = trimmed
      .replace(found, "\t")
      .split(/[\t,;|]/)
      .map((f) => f.replace(/[<>"()[\]]/g, " ").replace(/\s+/g, " ").trim())
      .filter(Boolean);
    const badge = fields.find((f) => ID_LIKE.test(f)) ?? null;
    const name = fields.filter((f) => f !== badge).join(" ").slice(0, MAX_NAME);
    people.push({ line, name, email, badge: badge ? badge.replace(/^#/, "").slice(0, MAX_BADGE) : null });
  });

  return { people, problems };
}

/** The lines of a list that belong to these people, to put back in the box after some couldn't be invited. */
export function linesFor(text: string, people: ListedPerson[], emails: string[]): string {
  const keep = new Set(people.filter((p) => emails.includes(p.email)).map((p) => p.line));
  return text
    .split(/\r?\n/)
    .filter((_, i) => keep.has(i + 1))
    .join("\n");
}
