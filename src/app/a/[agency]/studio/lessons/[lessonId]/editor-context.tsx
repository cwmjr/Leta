"use client";

import { createContext, useContext } from "react";
import type { LessonForm } from "@/lib/learn/types";
import type { TutorSource } from "@/lib/tutor/refs";

export type EditorOptions = {
  statutes: { id: string; label: string }[];
  cases: { id: string; label: string }[];
  procedures: { id: string; label: string }[];
  /** Published forms, with the version trainees would get now. */
  forms: { id: string; label: string; versionId: string }[];
};

type EditorContextValue = {
  options: EditorOptions;
  /** Passages the lesson can show as citations, by ref. */
  sources: ReadonlyMap<string, TutorSource>;
  findSources: (query: string, where: "law" | "policy") => Promise<{ sources: TutorSource[]; message?: string }>;
  addSources: (sources: TutorSource[]) => void;
  /** Forms already loaded, by version id. */
  forms: Record<string, LessonForm>;
  loadForm: (formId: string) => Promise<LessonForm | null>;
};

export const EditorContext = createContext<EditorContextValue | null>(null);

export function useEditor(): EditorContextValue {
  const value = useContext(EditorContext);
  if (!value) throw new Error("Block forms must be inside a LessonEditor");
  return value;
}
