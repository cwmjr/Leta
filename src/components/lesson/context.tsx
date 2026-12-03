"use client";

import { createContext, useContext } from "react";
import { RichText } from "@/components/content/rich-text";
import type { LessonLibrary } from "@/lib/learn/types";
import type { TutorSource } from "@/lib/tutor/refs";

type LessonContextValue = {
  /** The agency's address, for links into it. Null on a public link, which leads nowhere else. */
  slug: string | null;
  library: LessonLibrary;
  sources: ReadonlyMap<string, TutorSource>;
  /** Refs in the order they're numbered across the whole lesson. */
  order: string[];
  anchorFor: (ref: string) => string;
  /** Whose unfinished writing to keep in this browser. Null in a preview, which keeps none. */
  draftsFor: string | null;
};

export const LessonContext = createContext<LessonContextValue | null>(null);

export function useLesson(): LessonContextValue {
  const value = useContext(LessonContext);
  if (!value) throw new Error("Lesson blocks must be inside a LessonPlayer");
  return value;
}

/** A block's Markdown, with citations numbered across the lesson. */
export function LessonText({ text, className }: { text: string; className?: string }) {
  const { sources, order, anchorFor } = useLesson();
  if (!text.trim()) return null;
  return <RichText text={text} sources={sources} order={order} anchorFor={anchorFor} diagramLabel="Diagram in this lesson" className={className} />;
}
