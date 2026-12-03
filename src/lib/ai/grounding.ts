// Checks that a quote the AI gives as its source really appears in the cited document. Proposals
// whose quote can't be found are flagged so the admin knows not to trust them blindly.

/** Lowercase, straight quotes and dashes, line-break hyphenation rejoined, single spaces. */
export function normalizeForQuote(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”‟″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/(\w)-\s*\n\s*(\w)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const MIN_QUOTE_CHARS = 12;

/**
 * True when every part of the quote (split at "..." or "…") appears in the text, in order. Very
 * short quotes don't count as evidence.
 */
export function quoteAppears(quote: string, text: string): boolean {
  const haystack = normalizeForQuote(text);
  const parts = normalizeForQuote(quote)
    .split(/\.\.\.|…/)
    .map((p) => p.replace(/^[\s"'.,;:]+|[\s"'.,;:]+$/g, ""))
    .filter(Boolean);
  if (parts.length === 0 || parts.join(" ").length < MIN_QUOTE_CHARS) return false;
  let from = 0;
  for (const part of parts) {
    const at = haystack.indexOf(part, from);
    if (at < 0) return false;
    from = at + part.length;
  }
  return true;
}
