"use client";

import { useEffect, useId, useState } from "react";
import { cn } from "@/lib/utils";

type Mermaid = (typeof import("mermaid"))["default"];
let mermaidPromise: Promise<Mermaid> | null = null;

function loadMermaid(): Promise<Mermaid> {
  mermaidPromise ??= import("mermaid").then(({ default: mermaid }) => {
    // strict: no HTML labels, no click handlers, no scripts from diagram text.
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "neutral", fontFamily: "inherit" });
    return mermaid;
  });
  return mermaidPromise;
}

type Props = {
  code: string;
  className?: string;
  label: string;
  /** Shown when the source is invalid, instead of the parser's message (which only helps an editor). */
  fallback?: React.ReactNode;
};

/** Renders Mermaid source to SVG in the browser. */
export function MermaidDiagram({ code, className, label, fallback }: Props) {
  const id = `mmd-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [result, setResult] = useState<{ code: string; svg?: string; error?: string } | null>(null);

  useEffect(() => {
    if (!code.trim()) return;
    let cancelled = false;
    loadMermaid()
      .then((mermaid) => mermaid.render(id, code))
      .then(({ svg }) => !cancelled && setResult({ code, svg }))
      .catch((e: unknown) => !cancelled && setResult({ code, error: e instanceof Error ? e.message : String(e) }));
    return () => {
      cancelled = true;
    };
  }, [code, id]);

  if (!code.trim()) return null;
  if (!result || result.code !== code) {
    return <div className={cn("h-24 animate-pulse rounded-lg bg-muted", className)} aria-label="Drawing diagram" />;
  }
  if (result.error) {
    if (fallback !== undefined) return fallback;
    return (
      <p className={cn("rounded-lg bg-destructive/10 p-3 font-mono text-xs whitespace-pre-wrap text-destructive", className)} role="alert">
        {result.error.split("\n").slice(0, 4).join("\n")}
      </p>
    );
  }
  return (
    <div
      role="img"
      aria-label={label}
      className={cn("overflow-x-auto [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full", className)}
      // Mermaid output in strict mode is sanitised SVG.
      dangerouslySetInnerHTML={{ __html: result.svg ?? "" }}
    />
  );
}
