"use client";

import { isValidElement, useMemo } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { MermaidDiagram } from "@/components/diagrams/mermaid-diagram";
import { linkCitations, refFromHref, type TutorSource } from "@/lib/tutor/refs";
import { cn } from "@/lib/utils";

/** Text of a fenced code block and its language, from the <code> element react-markdown puts in <pre>. */
function readCode(children: React.ReactNode): { language: string; code: string } {
  if (!isValidElement<{ className?: string; children?: React.ReactNode }>(children)) return { language: "", code: "" };
  const language = /language-([\w-]+)/.exec(children.props.className ?? "")?.[1] ?? "";
  return { language, code: String(children.props.children ?? "").trimEnd() };
}

type Props = {
  /** Markdown that may cite sources as [[law:3f2a9c1b]]. Raw HTML and links to other sites are not rendered. */
  text: string;
  sources: ReadonlyMap<string, TutorSource>;
  /** The refs in the order they're numbered. Defaults to the order they appear in this text. */
  order?: string[];
  /** Id of the source card a citation points to. */
  anchorFor: (ref: string) => string;
  streaming?: boolean;
  /** Who wrote it, for the diagram's label. */
  diagramLabel?: string;
  className?: string;
};

/** Markdown with numbered citation chips and Mermaid diagrams. Used for the tutor's answers and for lessons. */
export function RichText({ text, sources, order, anchorFor, streaming = false, diagramLabel = "Diagram", className }: Props) {
  const markdown = useMemo(() => linkCitations(text, order), [text, order]);

  const components = useMemo<Components>(
    () => ({
      a: ({ href, children }) => {
        const ref = refFromHref(href);
        // Only sources are linked; any other link is shown as plain text.
        if (!ref) return <>{children}</>;
        const source = sources.get(ref);
        if (!source) {
          return (
            <sup title="This citation doesn't match any source" className="ml-0.5 rounded bg-destructive/10 px-1 text-[0.65rem] font-medium text-destructive">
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
      h3: ({ children }) => <h3 className="mt-3 mb-1 font-medium first:mt-0">{children}</h3>,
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
              label={diagramLabel}
              className="my-3 rounded-lg border bg-white p-4"
              fallback={<p className="my-3 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">This diagram couldn&apos;t be drawn.</p>}
            />
          );
        }
        return <pre className="my-3 overflow-x-auto rounded-lg bg-muted p-3 text-xs whitespace-pre-wrap">{code}</pre>;
      },
    }),
    [sources, streaming, anchorFor, diagramLabel],
  );

  return (
    <div className={cn("text-sm leading-relaxed", className)}>
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {markdown}
      </Markdown>
    </div>
  );
}
