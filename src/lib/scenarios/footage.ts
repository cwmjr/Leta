// Footage files: what can be uploaded, and where it goes. The first part of a path is always the agency's id,
// which storage policies use to decide who may touch it.

import { safeFileName } from "@/lib/library/storage";

export const FOOTAGE_BUCKET = "footage";
export const FOOTAGE_MIME_TYPES = ["video/mp4", "video/webm", "video/quicktime"] as const;

/** The biggest file the project's storage takes, in MB. Supabase's free plan stops at 50; raise this after upgrading. */
export const MAX_FOOTAGE_MB = Number(process.env.NEXT_PUBLIC_MAX_FOOTAGE_MB) || 50;

export const footagePath = (agencyId: string, fileName: string) => `${agencyId}/${crypto.randomUUID()}/${safeFileName(fileName)}`;

/** What whoever uploads footage confirms. */
export const ATTESTATION = [
  "Our agency has the right to use this video for training.",
  "It has been reviewed, and everything that has to be redacted is: faces, names, plates, addresses and anything confidential.",
  "It isn't evidence in an open case, and it contains no criminal justice information (CJI).",
];
