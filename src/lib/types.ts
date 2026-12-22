// Hand-written row types for the phase 1 tables. Replace with generated types
// (`supabase gen types typescript`) once the schema settles.

export type MemberRole = "admin" | "fto" | "trainee";
export type MemberStatus = "invited" | "active" | "disabled";
export type AgencyStatus = "active" | "suspended";

export type AgencySettings = {
  /** FTOs see the Studio and can draft lessons and scenarios. Missing on older agencies: off. */
  fto_builds_training?: boolean;
  fto_can_publish: boolean;
  tutor_scope: "training_set" | "whole_library";
};

export type Agency = {
  id: string;
  name: string;
  slug: string;
  state: string | null;
  /** County or parish, or empty. */
  county: string;
  /** Empty for an agency that serves a whole county. */
  city: string;
  jurisdiction: string | null;
  logo_path: string | null;
  primary_color: string | null;
  settings: AgencySettings;
  status: AgencyStatus;
  is_demo: boolean;
  ai_monthly_budget_usd: number;
  created_at: string;
};

export type Membership = {
  id: string;
  agency_id: string;
  user_id: string;
  role: MemberRole;
  status: MemberStatus;
  badge_number: string | null;
  cohort_id: string | null;
  invited_at: string;
  activated_at: string | null;
};

export type Profile = {
  id: string;
  email: string;
  full_name: string;
};

export type Cohort = {
  id: string;
  agency_id: string;
  name: string;
  starts_on: string | null;
  ends_on: string | null;
};

export const ROLE_LABELS: Record<MemberRole, string> = {
  admin: "Agency admin",
  fto: "FTO",
  trainee: "Trainee",
};

export const isStaffRole = (role: MemberRole) => role === "admin" || role === "fto";

/** Who sees the Studio. An agency that already lets FTOs publish lets them build too. */
export const canBuildTraining = (agency: Pick<Agency, "settings">, role: MemberRole) =>
  role === "admin" || (role === "fto" && (agency.settings.fto_builds_training === true || agency.settings.fto_can_publish === true));

/** Standard result shape for Server Actions used with useActionState. */
export type ActionState = { ok: boolean; message?: string; fieldErrors?: Record<string, string> };
export const initialActionState: ActionState = { ok: false };
