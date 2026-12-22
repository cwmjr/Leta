// Row types for the agency library (migration 20261202000100_library.sql).

export type ObjectiveKind = "report_writing" | "form" | "procedure" | "statute" | "case_law" | "policy";
export type StandardsDocType = "report_manual" | "policy" | "procedure" | "other";
export type IngestStatus = "uploaded" | "processing" | "ready" | "failed";
export type FormVersionStatus = "draft" | "published" | "retired";
export type FormLayoutSource = "acroform" | "ai_detected" | "manual";
export type FormFieldType =
  | "text"
  | "multiline"
  | "number"
  | "date"
  | "time"
  | "datetime"
  | "checkbox"
  | "radio"
  | "select"
  | "signature"
  | "initials";
export type GradingMethod =
  | "exact"
  | "one_of"
  | "numeric_tolerance"
  | "date_time_tolerance"
  | "keywords"
  | "ai_rubric"
  | "manual"
  | "not_graded";

export type Category = {
  id: string;
  agency_id: string;
  name: string;
  description: string;
  sort_order: number;
  archived_at: string | null;
};

export type EventTag = { id: string; agency_id: string; key: string; label: string; description: string };

export type Objective = {
  id: string;
  agency_id: string;
  category_id: string | null;
  code: string;
  title: string;
  description: string;
  kind: ObjectiveKind;
  sort_order: number;
  archived_at: string | null;
};

export type StandardsDocument = {
  id: string;
  agency_id: string;
  title: string;
  doc_type: StandardsDocType;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  version_label: string;
  effective_on: string | null;
  revised_on: string | null;
  ingest_status: IngestStatus;
  ingest_error?: string | null;
  page_count?: number | null;
  chunk_count?: number;
  ingested_at?: string | null;
  created_at: string;
};

export type DepartmentForm = {
  id: string;
  agency_id: string;
  name: string;
  code: string;
  description: string;
  policy_document_id: string | null;
  current_version_id: string | null;
  archived_at: string | null;
  created_at: string;
};

/** A rendered page image: path in the `library` bucket, size in pixels at the version's DPI. */
export type FormPage = { path: string; width: number; height: number };

export type FormVersion = {
  id: string;
  agency_id: string;
  form_id: string;
  version_no: number;
  status: FormVersionStatus;
  source_path: string;
  source_kind: "pdf" | "image";
  source_file_name: string;
  pages: FormPage[];
  render_dpi: number;
  layout_source: FormLayoutSource;
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

/** A box on a page, as fractions (0–1) of the page's width and height. Page numbers start at 1. */
export type Box = { page: number; x: number; y: number; w: number; h: number };

export type FieldOption = { value: string; label: string; box?: Box };

export type FormField = Box & {
  id?: string;
  key: string;
  label: string;
  field_type: FormFieldType;
  options: FieldOption[];
  font_size: number | null;
  max_length: number | null;
  tab_order: number;
  required: boolean;
  guidance: string;
  grading_method: GradingMethod;
  points: number;
};

export type ProcedureStep = { id: string; text: string; required: boolean; note: string };

export type Procedure = {
  id: string;
  agency_id: string;
  title: string;
  description: string;
  category_id: string | null;
  steps: ProcedureStep[];
  flowchart: string;
  source_document_id: string | null;
  archived_at: string | null;
};

export type PolicyRule = {
  id: string;
  agency_id: string;
  name: string;
  description: string;
  source_document_id: string | null;
  source_quote: string;
  active: boolean;
};

export const OBJECTIVE_KIND_LABELS: Record<ObjectiveKind, string> = {
  report_writing: "Report writing",
  form: "Form",
  procedure: "Procedure",
  statute: "Statute",
  case_law: "Case law",
  policy: "Policy",
};

export const DOC_TYPE_LABELS: Record<StandardsDocType, string> = {
  report_manual: "Report manual",
  policy: "Policy",
  procedure: "Procedure",
  other: "Other",
};

export const FIELD_TYPE_LABELS: Record<FormFieldType, string> = {
  text: "Text",
  multiline: "Multi-line text",
  number: "Number",
  date: "Date",
  time: "Time",
  datetime: "Date and time",
  checkbox: "Checkbox",
  radio: "Radio choice",
  select: "Drop-down",
  signature: "Signature",
  initials: "Initials",
};

export const GRADING_METHOD_LABELS: Record<GradingMethod, string> = {
  exact: "Exact match",
  one_of: "Any of several answers",
  numeric_tolerance: "Number within tolerance",
  date_time_tolerance: "Date/time within tolerance",
  keywords: "Contains keywords",
  ai_rubric: "Scored automatically against a rubric",
  manual: "Graded by reviewer",
  not_graded: "Not graded",
};

/** Sensible default grading for each field type (the admin can change it per field). */
export const DEFAULT_GRADING: Record<FormFieldType, GradingMethod> = {
  text: "exact",
  multiline: "ai_rubric",
  number: "numeric_tolerance",
  date: "date_time_tolerance",
  time: "date_time_tolerance",
  datetime: "date_time_tolerance",
  checkbox: "exact",
  radio: "exact",
  select: "exact",
  signature: "not_graded",
  initials: "not_graded",
};
