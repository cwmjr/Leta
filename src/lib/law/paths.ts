// Where the legal library's pages and files live. The shared library (null) is under /platform and
// the `shared/` storage folder; an agency's own is under its admin pages and its storage folder.

import { safeFileName } from "@/lib/library/storage";

export function lawPaths(slug: string | null) {
  const base = slug === null ? "/platform" : `/a/${slug}/admin/library`;
  return {
    law: `${base}/law`,
    source: (id: string) => `${base}/law/${id}`,
    cases: `${base}/cases`,
    case: (id: string) => `${base}/cases/${id}`,
  };
}

const folder = (agencyId: string | null) => agencyId ?? "shared";

export const lawFileFolder = (agencyId: string | null, sourceId: string) => `${folder(agencyId)}/law/${sourceId}`;
export const caseFileFolder = (agencyId: string | null, caseId: string) => `${folder(agencyId)}/cases/${caseId}`;

/**
 * Each upload gets its own subfolder, so a new version of a code never overwrites the old file
 * before the database points at the new one.
 */
export const lawFilePath = (agencyId: string | null, sourceId: string, uploadId: string, fileName: string) =>
  `${lawFileFolder(agencyId, sourceId)}/${uploadId}/${safeFileName(fileName)}`;
export const caseFilePath = (agencyId: string | null, caseId: string, uploadId: string, fileName: string) =>
  `${caseFileFolder(agencyId, caseId)}/${uploadId}/${safeFileName(fileName)}`;
