// What a request for a demo holds, for the form, the email and the platform admin's list. Pure.

/** Sworn officers at the agency, as the form asks. */
export const OFFICER_RANGES = {
  up_to_25: "Up to 25",
  "26_to_100": "26 to 100",
  "101_to_500": "101 to 500",
  over_500: "More than 500",
} as const;
export type OfficerRange = keyof typeof OFFICER_RANGES;

export const DEMO_STATUS_LABELS = { new: "New", contacted: "Contacted", closed: "Closed" } as const;
export type DemoStatus = keyof typeof DEMO_STATUS_LABELS;

export const DEMO_SOURCE_LABELS = { home: "Homepage", share: "Demo link", direct: "Direct" } as const;

export type DemoRequest = {
  id: string;
  created_at: string;
  name: string;
  email: string;
  phone: string | null;
  agency: string;
  title: string | null;
  state: string | null;
  officers: OfficerRange | null;
  message: string | null;
  source: keyof typeof DEMO_SOURCE_LABELS;
  source_title: string | null;
  likely_bot: boolean;
  status: DemoStatus;
  handled_by: string | null;
  handled_at: string | null;
};
