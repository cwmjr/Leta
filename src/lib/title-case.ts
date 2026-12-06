// Title Case for headings built from the app's own labels (never for what people typed, such as a
// module's name). Articles, short conjunctions and short prepositions stay lowercase unless first
// or last; words that already have capitals, such as FTO or AI, are left alone.

const SMALL = new Set(["a", "an", "the", "and", "but", "or", "nor", "for", "so", "yet", "as", "at", "by", "in", "of", "off", "on", "per", "to", "up", "via", "vs", "with", "from", "into"]);

export function titleCase(text: string): string {
  const words = text.split(" ");
  return words
    .map((word, i) => {
      if (word === "" || /[A-Z]/.test(word)) return word;
      if (i > 0 && i < words.length - 1 && SMALL.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}
