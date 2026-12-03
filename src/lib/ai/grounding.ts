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
const ELLIPSIS = /\.\.\.|…/;
const EDGE_PUNCTUATION = /^[\s"'.,;:]+|[\s"'.,;:]+$/g;

/**
 * Prepares a text once and returns a check for quotes from it. A quote counts when every part of it
 * (split at "..." or "…") appears in the text, in order. Quotes shorter than `minChars` don't count
 * as evidence; a statute's can be one word ("knowingly").
 */
export function quoteFinder(text: string, minChars = MIN_QUOTE_CHARS): (quote: string) => boolean {
  const haystack = normalizeForQuote(text);
  return (quote) => {
    const parts = normalizeForQuote(quote)
      .split(ELLIPSIS)
      .map((p) => p.replace(EDGE_PUNCTUATION, ""))
      .filter(Boolean);
    if (parts.length === 0 || parts.join(" ").length < minChars) return false;
    let from = 0;
    for (const part of parts) {
      const at = haystack.indexOf(part, from);
      if (at < 0) return false;
      from = at + part.length;
    }
    return true;
  };
}

/** Checks one quote against one text. */
export const quoteAppears = (quote: string, text: string): boolean => quoteFinder(text)(quote);
