// Row types for the Learn half (migration 20261205000100_learn.sql), and what the lesson player needs.

import type { FieldGrade } from "@/lib/forms/grade-field";
import type { FormField, ProcedureStep } from "@/lib/library/types";
import type { CaseTreatment, LawDegree, LawElement } from "@/lib/law/types";
import type { Block, FormFieldKey, KeyOf } from "./blocks";
import type { KnowledgeResult } from "./grade";

export type ModuleStatus = "draft" | "published" | "archived";
export type LessonVersionStatus = "draft" | "published" | "retired";
export type LessonSourceKind = "law" | "case" | "policy" | "form" | "procedure";

export type LearnModule = {
  id: string;
  agency_id: string;
  category_id: string | null;
  title: string;
  description: string;
  sort_order: number;
  status: ModuleStatus;
  ai_generated: boolean;
  published_at: string | null;
};

export type Lesson = {
  id: string;
  agency_id: string;
  module_id: string;
  title: string;
  summary: string;
  brief: string;
  sort_order: number;
  current_version_id: string | null;
  archived_at: string | null;
};

/** Modules and single lessons bundled under one name, assigned in one go. */
export type Course = {
  id: string;
  agency_id: string;
  title: string;
  description: string;
  archived_at: string | null;
  created_at: string;
};

/** A whole module or a single lesson in a course. */
export type CourseItem = { id: string; course_id: string; module_id: string | null; lesson_id: string | null; sort_order: number };

export type LessonVersion = {
  id: string;
  lesson_id: string;
  version_no: number;
  status: LessonVersionStatus;
  blocks: Block[];
  ai_generated: boolean;
  published_at: string | null;
  updated_at: string;
};

export type LessonSource = {
  kind: LessonSourceKind;
  ref: string;
  label: string;
  excerpt: string;
  law_section_id: string | null;
  case_id: string | null;
  document_id: string | null;
  form_id: string | null;
  procedure_id: string | null;
  body_hash: string | null;
};

/** The warning on a citation of a statute whose text has changed since the lesson was checked. */
export const SOURCE_CHANGED = "This section changed after the lesson was written. Open it to read the current text.";

export const MODULE_STATUS_LABELS: Record<ModuleStatus, string> = { draft: "Draft", published: "Published", archived: "Archived" };

// ---------------------------------------------------------------------------------------------
// Library content a lesson shows, loaded fresh each time so it's never out of date
// ---------------------------------------------------------------------------------------------
export type LessonLaw = {
  id: string;
  citation: string;
  heading: string;
  body: string;
  elements: LawElement[];
  degrees: LawDegree[];
  note: string;
  removed: boolean;
};
export type LessonCase = {
  id: string;
  name: string;
  citation: string;
  court: string;
  holding: string;
  rules: LawElement[];
  verified: boolean;
  treatment: CaseTreatment;
  treatmentNote: string;
};
export type LessonForm = { versionId: string; formId: string; name: string; pages: { url: string; width: number; height: number }[]; fields: FormField[] };
export type LessonProcedure = { id: string; title: string; description: string; steps: ProcedureStep[]; flowchart: string };

export type LessonLibrary = {
  laws: Record<string, LessonLaw>;
  cases: Record<string, LessonCase>;
  forms: Record<string, LessonForm>;
  procedures: Record<string, LessonProcedure>;
};

// ---------------------------------------------------------------------------------------------
// Results of interactive blocks, as stored in lesson_attempts.result and shown to the member
// ---------------------------------------------------------------------------------------------
export type CriterionFeedback = { id: string; met: "yes" | "partly" | "no"; comment: string };
/** Null feedback: AI was off, over budget or failing, so the member compares with the model answer. */
export type WritingFeedback = { items: CriterionFeedback[]; strength: string; next: string } | null;

export type AttemptResult =
  | { type: "knowledge_check"; result: KnowledgeResult }
  | { type: "practice"; feedback: WritingFeedback; notice: string | null; key: KeyOf<"practice"> }
  | { type: "fix_it"; feedback: WritingFeedback; notice: string | null; key: KeyOf<"fix_it"> }
  | {
      type: "form_practice";
      grades: FieldGrade[];
      /** The coach's comments on free-text cells, by field key. */
      comments: Record<string, string>;
      notice: string | null;
      fields: FormFieldKey[];
      score: number;
      max: number;
    };

/** What a member last handed in for a block, so a lesson can be picked up where it was left. */
export type SavedAttempt = { response: unknown; result: AttemptResult; passed: boolean };
