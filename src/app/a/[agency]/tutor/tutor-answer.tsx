"use client";

import Link from "next/link";
import { isValidElement, useId, useMemo } from "react";
import { AlertTriangleIcon, FileTextIcon, GavelIcon, ScaleIcon } from "lucide-react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Badge } from "@/components/ui/badge";
import { MermaidDiagram } from "@/components/diagrams/mermaid-diagram";
import { citedRefs, linkCitations, refFromHref, type SourceKind, type TutorSource } from "@/lib/tutor/refs";

const ICONS: Record<SourceKind, typeof ScaleIcon> = { law: ScaleIcon, case: GavelIcon, policy: FileTextIcon };

const sourceHref = (slug: string, s: TutorSource) => (s.kind === "law" ? `/a/${slug}/law/sections/${s.id}` : s.kind === "case" ? `/a/${slug}/law/cases/${s.id}` : null);

function SourceCard({ slug, source, number, anchor }: { slug: string; source: TutorSource; number: number; anchor: string }) {
  const Icon = ICONS[source.kind];
  const href = sourceHref(slug, source);
  return (
    <li id={anchor} className="scroll-mt-20 rounded-lg border bg-background text-sm target:border-primary">
      <details>
        <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-2">
          <span className="grid size-5 shrink-0 place-items-center rounded-full bg-muted text-xs tabular-nums">{number}</span>
          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="font-medium">{source.label}</span>
            {source.title && <span className="text-muted-foreground"> · {source.title}</span>}
          </span>
          {!source.in_training && <Badge variant="secondary">Outside training set</Badge>}
        </summary>
        <div className="space-y-2 border-t px-3 py-2">
          {source.warnings.map((w) => (
            <p key={w} className="flex items-start gap-1.5 text-xs text-destructive">
              <AlertTriangleIcon className="mt-px size-3.5 shrink-0" aria-hidden />
              {w}
            </p>
          ))}
          <p className="max-h-72 overflow-y-auto text-xs leading-relaxed whitespace-pre-line text-muted-foreground">
            {source.text}
            {source.partial && " …"}
          </p>
          {href && (
            <Link href={href} className="text-xs font-medium underline">
              Open {source.kind === "law" ? "the section" : "the case"}
            </Link>
          )}
        </div>
      </details>
    </li>
  );
}

/** Text of a fenced code block and its language, from the <code> element react-markdown puts in <pre>. */
function readCode(children: React.ReactNode): { language: string; code: string } {
  if (!isValidElement<{ className?: string; children?: React.ReactNode }>(children)) return { language: "", code: "" };
  const language = /language-([\w-]+)/.exec(children.props.className ?? "")?.[1] ?? "";
  return { language, code: String(children.props.children ?? "").trimEnd() };
}

type Props = { slug: string; text: string; sources: ReadonlyMap<string, TutorSource>; streaming: boolean };

/** A tutor answer: Markdown with citation chips and diagrams, then the passages it cites. */
export function TutorAnswer({ slug, text, sources, streaming }: Props) {
  const id = useId();
  const refs = useMemo(() => citedRefs(text), [text]);
  const markdown = useMemo(() => linkCitations(text), [text]);
  const cited = refs.map((ref, i) => ({ ref, number: i + 1, source: sources.get(ref) }));
  const supported = cited.filter((c): c is typeof c & { source: TutorSource } => c.source !== undefined);
  const anchorFor = (ref: string) => `${id}-${ref.replace(":", "-")}`;

  const components = useMemo<Components>(
    () => ({
      a: ({ href, children }) => {
        const ref = refFromHref(href);
        // The tutor only links to its sources; any other link is shown as plain text.
        if (!ref) return <>{children}</>;
        const source = sources.get(ref);
        if (!source) {
          return (
            <sup title="This citation doesn't match anything the tutor looked up" className="ml-0.5 rounded bg-destructive/10 px-1 text-[0.65rem] font-medium text-destructive">
              unsupported
            </sup>
          );
        }
        return (
          <sup className="ml-0.5">
            <a
              href={`#${anchorFor(ref)}`}
              title={source.label}
              aria-label={`Source ${String(children)}: ${source.label}`}
              onClick={() => document.getElementById(anchorFor(ref))?.querySelector("details")?.setAttribute("open", "")}
              className="rounded bg-primary/10 px-1 text-[0.65rem] font-medium text-primary no-underline hover:bg-primary/20"
            >
              {children}
            </a>
          </sup>
        );
      },
      img: () => null,
      h1: ({ children }) => <h3 className="mt-4 mb-2 font-semibold first:mt-0">{children}</h3>,
      h2: ({ children }) => <h3 className="mt-4 mb-2 font-semibold first:mt-0">{children}</h3>,
      h3: ({ children }) => <h4 className="mt-3 mb-1 font-medium first:mt-0">{children}</h4>,
      p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
      ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
      ol: ({ children, start }) => (
        <ol start={start} className="my-2 list-decimal space-y-1 pl-5">
          {children}
        </ol>
      ),
      blockquote: ({ children }) => <blockquote className="my-2 border-l-2 pl-3 text-muted-foreground">{children}</blockquote>,
      table: ({ children }) => (
        <div className="my-3 overflow-x-auto">
          <table className="w-full text-left text-sm">{children}</table>
        </div>
      ),
      th: ({ children }) => <th className="border-b px-2 py-1 font-medium">{children}</th>,
      td: ({ children }) => <td className="border-b px-2 py-1 align-top">{children}</td>,
      code: ({ children }) => <code className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{children}</code>,
      pre: ({ children }) => {
        const { language, code } = readCode(children);
        if (language === "mermaid") {
          if (streaming) return <div className="my-3 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Drawing a diagram…</div>;
          return (
            <MermaidDiagram
              code={code}
              label="Diagram from the tutor"
              className="my-3 rounded-lg border bg-white p-4"
              fallback={<p className="my-3 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">This diagram couldn&apos;t be drawn. Ask the tutor to try it again.</p>}
            />
          );
        }
        return <pre className="my-3 overflow-x-auto rounded-lg bg-muted p-3 text-xs whitespace-pre-wrap">{code}</pre>;
      },
    }),
    // anchorFor only depends on id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sources, streaming, id],
  );

  return (
    <div className="space-y-4">
      <div className="text-sm leading-relaxed">
        <Markdown remarkPlugins={[remarkGfm]} components={components}>
          {markdown}
        </Markdown>
      </div>
      {!streaming && supported.length > 0 && (
        <section aria-label="Sources">
          <h3 className="mb-2 text-xs font-medium text-muted-foreground">Sources</h3>
          <ol className="space-y-1.5">
            {supported.map((c) => (
              <SourceCard key={c.ref} slug={slug} source={c.source} number={c.number} anchor={anchorFor(c.ref)} />
            ))}
          </ol>
        </section>
      )}
      {!streaming && refs.length === 0 && text.length > 400 && (
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <AlertTriangleIcon className="mt-px size-3.5 shrink-0" aria-hidden />
          This answer cites no sources from your agency&apos;s library. Check it before relying on it.
        </p>
      )}
    </div>
  );
}
