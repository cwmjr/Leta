"use client";

import { createContext, useContext } from "react";
import type { CommentCategory } from "@/lib/scenarios/review";
import type { NewComment, ScoreRow, SubmissionComment } from "@/lib/scenarios/types";
import type { Work } from "@/lib/scenarios/work";
import type { ActionState } from "@/lib/types";

/** What a reviewer can do. Missing for everyone who only reads. */
export type Desk = {
  /** Null takes a person's score back. */
  score: (row: ScoreRow, score: number | null, comment: string) => Promise<ActionState>;
  /** Takes AI's suggestions for what still waits in a task. */
  accept: (taskId: string) => Promise<ActionState>;
  addComment: (comment: NewComment) => Promise<ActionState>;
  /** Changes a comment, or keeps one that AI suggested. */
  saveComment: (id: string, change: { category: CommentCategory; body: string }) => Promise<ActionState>;
  dropComment: (id: string) => Promise<ActionState>;
};

export type ReviewInfo = {
  desk: Desk | null;
  comments: SubmissionComment[];
  /** What reviewers are called, by id. */
  people: Record<string, string>;
  /** The hand-in before this one, to see what changed. For staff. */
  previous: { work: Work; scores: ScoreRow[] } | null;
  /** Where filled-in forms can be downloaded, up to the form version's id. */
  pdf: { base: string; query: string } | null;
};

export const NO_REVIEW: ReviewInfo = { desk: null, comments: [], people: {}, previous: null, pdf: null };
const Context = createContext<ReviewInfo>(NO_REVIEW);
export const ReviewProvider = ({ value, children }: { value: ReviewInfo; children: React.ReactNode }) => <Context.Provider value={value}>{children}</Context.Provider>;
export const useReview = () => useContext(Context);
