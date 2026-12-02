// Paths inside the private `library` bucket. The first segment is always the agency id: storage
// policies use it to decide who may read (agency members) and write (agency admins).

export const LIBRARY_BUCKET = "library";
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export const DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
] as const;
export const FORM_SOURCE_MIME_TYPES = ["application/pdf", "image/png", "image/jpeg"] as const;

/** Keeps letters, digits, dot, dash and underscore; everything else becomes "-". */
export function safeFileName(name: string): string {
  const cleaned = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|-+$/g, "");
  return (cleaned || "file").slice(-120);
}

export const documentPath = (agencyId: string, documentId: string, fileName: string) =>
  `${agencyId}/standards/${documentId}/${safeFileName(fileName)}`;

/** Folder for one upload of a form layout: source file plus rendered page images. */
export const formUploadFolder = (agencyId: string, formId: string, uploadId: string) =>
  `${agencyId}/forms/${formId}/${uploadId}`;

export const isInFolder = (path: string, folder: string) =>
  path.startsWith(`${folder}/`) && !path.includes("..") && !path.includes("//");

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
