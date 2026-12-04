// Row types for the Test half (migration 20261207000100_test.sql), and what its pages need.

import type { LessonForm } from "@/lib/learn/types";
import type { ReportCriterion, ReportSection, ScenarioContent, TaskType } from "./content";
import type { CommentCategory } from "./review";
import type { Work } from "./work";

export type ScenarioPool = "practice" | "test";
export type ScenarioDifficulty = "basic" | "intermediate" | "advanced";
export type ScenarioVersionStatus = "draft" | "published" | "retired";
export type FormsMode = "shown" | "identify";
export type ResultsMode = "immediate" | "after_review";
export type SubmissionStatus = "in_progress" | "submitted";
export type ScoreStatus = "correct" | "partial" | "incorrect" | "review";
export type ScoredBy = "auto" | "ai" | "reviewer";

export const POOL_LABELS: Record<ScenarioPool, string> = { practice: "Practice", test: "Test" };
export const DIFFICULTY_LABELS: Record<ScenarioDifficulty, string> = { basic: "Basic", intermediate: "Intermediate", advanced: "Advanced" };

export type ReportType = {
  id: string;
  agency_id: string;
  name: string;
  description: string;
  sections: ReportSection[];
  criteria: ReportCriterion[];
  archived_at: string | null;
};

export type ScenarioRow = {
  id: string;
  agency_id: string;
  category_id: string | null;
  title: string;
  pool: ScenarioPool;
  difficulty: ScenarioDifficulty;
  current_version_id: string | null;
  archived_at: string | null;
};

export type ScenarioPlan = { brief: string; tasks: TaskType[]; report_type_id: string | null };

export type ScenarioVersion = {
  id: string;
  scenario_id: string;
  version_no: number;
  status: ScenarioVersionStatus;
  content: ScenarioContent;
  video_id: string | null;
  ai_generated: boolean;
  published_at: string | null;
  updated_at: string;
};

export type VideoAsset = {
  id: string;
  title: string;
  description: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  duration_seconds: number | null;
  attested_at: string;
  ai_processing_allowed: boolean;
  delete_after: string | null;
  created_at: string;
};

export type Assignment = {
  id: string;
  agency_id: string;
  title: string;
  instructions: string;
  forms_mode: FormsMode;
  library_open: boolean;
  tutor_allowed: boolean;
  time_limit_minutes: number | null;
  max_attempts: number | null;
  results: ResultsMode;
  lessons_first: boolean;
  opens_at: string | null;
  due_at: string | null;
  archived_at: string | null;
  created_by: string | null;
  created_at: string;
};

export type Submission = {
  id: string;
  agency_id: string;
  user_id: string;
  scenario_id: string;
  version_id: string;
  assignment_id: string | null;
  attempt_no: number;
  status: SubmissionStatus;
  forms_mode: FormsMode;
  library_open: boolean;
  tutor_allowed: boolean;
  results: ResultsMode;
  started_at: string;
  deadline_at: string | null;
  submitted_at: string | null;
  work: Work;
  work_rev: number;
  released_at: string | null;
  /** When a reviewer last gave it back for changes. */
  returned_at: string | null;
};

export type ScoreRow = {
  task_id: string;
  /** What was checked: "form:<id>:<cell>", "offense:<id>", "question:<id>", "criterion:<id>"… */
  item: string;
  label: string;
  sort_order: number;
  status: ScoreStatus;
  score: number;
  max_score: number;
  scored_by: ScoredBy | null;
  /** Why, or what was expected. */
  note: string;
  /** What AI suggests for something that waits, or what it was before a person changed it. */
  suggested_score: number | null;
  suggested_note: string;
  suggested_by: ScoredBy | null;
  /** The status before a person scored it. Only set while their score stands. */
  original_status: ScoreStatus | null;
  /** What the reviewer tells the trainee about it. */
  comment: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
};

/** The rest of a score nobody has looked at. */
export const UNREVIEWED = { suggested_score: null, suggested_note: "", suggested_by: null, original_status: null, comment: "", reviewed_by: null, reviewed_at: null } as const;

export type SubmissionComment = {
  id: string;
  task_id: string;
  /** "section:<id>" of a report, or an item as in the scores. Empty: the whole task. */
  target: string;
  /** Where the passage is in that text. Null: it's about all of it. */
  start_at: number | null;
  end_at: number | null;
  quote: string;
  category: CommentCategory;
  body: string;
  /** AI's, and no reviewer has kept it yet. */
  suggested: boolean;
  created_by: string | null;
};
export type NewComment = Pick<SubmissionComment, "task_id" | "target" | "start_at" | "end_at" | "quote" | "category" | "body">;

export type ReviewDecision = "returned" | "approved";
export type Review = { summary: string; decision: ReviewDecision | null; decided_by: string | null; decided_at: string | null };
export type ReviewLesson = { lesson_id: string; title: string; module: string; reason: string };

/** AI's comments on a whole task, by task id. */
export type TaskFeedback = Record<string, { strength: string; next: string }>;
export type Grade = { percent: number | null; waiting: number; feedback: TaskFeedback; graded_at: string };

// ---------------------------------------------------------------------------------------------
// What the workspace shows
// ---------------------------------------------------------------------------------------------
/** A statute a trainee can choose. Degrees are only names: when each applies is for them to know. With none listed, they type it. */
export type StatuteChoice = { id: string; label: string; degrees: string[] };
export type CaseChoice = { id: string; label: string };
export type FormChoice = { formId: string; versionId: string; name: string; description: string };

export type WorkspaceLibrary = {
  statutes: StatuteChoice[];
  cases: CaseChoice[];
  /** "shown": the forms to fill in. "identify": every form the agency has, to choose from. */
  formsMode: FormsMode;
  forms: FormChoice[];
  /** Forms with their pages and cells, by version id, for the ones shown or already chosen. */
  loadedForms: Record<string, LessonForm>;
};

export type PlayableVideo = { url: string; title: string } | { missing: true };
