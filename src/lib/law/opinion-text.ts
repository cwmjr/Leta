// Turns a court opinion's HTML into plain text, and names its parts. Pure, so it can be unit-tested.

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", sect: "§", para: "¶", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", hellip: "…" };

function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (whole, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
  });
}

/** Paragraphs become blank lines; page markers from the printed reporter ("*23") are dropped. */
export function opinionHtmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "")
      .replace(/<(span|a)\b[^>]*class="[^"]*(?:star-pagination|page-number|page-label)[^"]*"[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/\s+/g, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/?(?:p|div|blockquote|h[1-6]|li|ul|ol|table|tr|section|center|pre|opinion|author)\b[^>]*>/gi, "\n\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t ]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** CourtListener's opinion types, which start with a number that sorts them. */
const OPINION_TYPES: Record<string, string> = {
  "010": "Opinion",
  "015": "Unanimous opinion",
  "020": "Opinion of the court",
  "025": "Plurality opinion",
  "030": "Concurrence",
  "035": "Concurrence in part",
  "040": "Dissent",
  "050": "Addendum",
};

export const opinionLabel = (type: string) => OPINION_TYPES[type.slice(0, 3)] ?? "Opinion";

/** All of a decision's opinions as one text, each under its own heading, main opinion first. */
export function joinOpinions(opinions: { type: string; author: string; text: string }[]): string {
  return [...opinions]
    .sort((a, b) => a.type.localeCompare(b.type))
    .filter((o) => o.text.trim())
    .map((o) => {
      const heading = `${opinionLabel(o.type)}${o.author ? ` (${o.author})` : ""}`;
      return opinions.length > 1 ? `${heading.toUpperCase()}\n\n${o.text.trim()}` : o.text.trim();
    })
    .join("\n\n");
}
