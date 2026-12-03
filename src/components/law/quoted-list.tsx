import { AlertTriangleIcon, QuoteIcon } from "lucide-react";

/** The words of the law something is based on, flagged when they aren't actually in the text. */
export function SourceQuote({ quote, verified }: { quote: string; verified: boolean }) {
  if (!quote) return null;
  return (
    <p className="mt-0.5 flex items-start gap-1.5 text-xs text-muted-foreground">
      {verified ? <QuoteIcon className="mt-0.5 size-3 shrink-0" aria-hidden /> : <AlertTriangleIcon className="mt-0.5 size-3 shrink-0 text-destructive" aria-hidden />}
      <span>
        {quote}
        {!verified && <span className="text-destructive"> (not found in the text)</span>}
      </span>
    </p>
  );
}

/** Elements or rules as trainees see them. */
export function QuotedList({ items }: { items: { id: string; text: string; quote: string; quote_verified: boolean }[] }) {
  return (
    <ol className="list-decimal space-y-2 pl-5 text-sm">
      {items.map((item) => (
        <li key={item.id}>
          {item.text}
          <SourceQuote quote={item.quote} verified={item.quote_verified} />
        </li>
      ))}
    </ol>
  );
}
