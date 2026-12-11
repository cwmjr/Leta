import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { LIBRARY_GROUPS, LIBRARY_SECTIONS } from "@/lib/library/sections";

/**
 * Every part of the Library, grouped by how much a new agency needs it, with what's in each. The ones to start with
 * say so while they're empty.
 */
export function LibrarySections({ base, holds }: { base: string; /** What each section holds, in words, by path; null when empty. */ holds: Record<string, string | null> }) {
  return (
    <section aria-labelledby="sections-title" className="space-y-5">
      <h2 id="sections-title" className="text-lg font-semibold">
        Your Library
      </h2>
      {LIBRARY_GROUPS.map((g) => (
        <div key={g.id} className="space-y-2">
          <div>
            <h3 className="font-medium">{g.title}</h3>
            <p className="text-sm text-muted-foreground">{g.note}</p>
          </div>
          <ul className="divide-y rounded-xl border">
            {LIBRARY_SECTIONS.filter((x) => x.group === g.id).map((x) => {
              const has = holds[x.path];
              return (
                <li key={x.path}>
                  <Link href={`${base}${x.path}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-muted/50">
                    <span className="min-w-56 flex-1">
                      <span className="block text-sm font-medium">{x.label}</span>
                      <span className="block text-xs text-muted-foreground">{x.about}</span>
                    </span>
                    {has ? (
                      <span className="text-sm text-muted-foreground tabular-nums">{has}</span>
                    ) : g.id === "start" ? (
                      <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
                        Needed
                      </Badge>
                    ) : (
                      <span className="text-sm text-muted-foreground">None yet</span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
