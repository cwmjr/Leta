import Link from "next/link";
import { cn } from "@/lib/utils";

export type TrainingView = "todo" | "lessons" | "practice" | "history";

export function TrainingNav({ slug, current }: { slug: string; current: TrainingView }) {
  const base = `/a/${slug}`;
  const items = [
    { id: "todo", label: "To do", href: `${base}/test` },
    { id: "lessons", label: "Browse lessons", href: `${base}/learn` },
    { id: "practice", label: "Practice", href: `${base}/test?view=practice` },
    { id: "history", label: "History", href: `${base}/test?view=history` },
  ];

  return (
    <nav aria-label="My training" className="mb-6 flex flex-wrap gap-1 border-b pb-2">
      {items.map(({ id, label, href }) => (
        <Link key={id} href={href} aria-current={current === id ? "page" : undefined} className={cn(
          "rounded-md px-3 py-2 text-sm hover:bg-muted",
          current === id ? "bg-muted font-medium" : "text-muted-foreground",
        )}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
