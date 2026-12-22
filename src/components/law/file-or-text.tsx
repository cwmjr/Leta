"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createClient } from "@/lib/supabase/client";
import { DOCUMENT_MIME_TYPES, LIBRARY_BUCKET, MAX_UPLOAD_BYTES } from "@/lib/library/storage";
import type { UploadInput } from "@/lib/law/actions";

export const ACCEPT = ".pdf,.docx,.txt," + DOCUMENT_MIME_TYPES.join(",");

/** Upload a file, or paste text (which is then stored as a plain-text file). */
export function FileOrText({ id, fileLabel, textLabel, placeholder, disabled }: { id: string; fileLabel: string; textLabel: string; placeholder: string; disabled: boolean }) {
  const [mode, setMode] = useState<"file" | "text">("file");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-4 text-sm" role="radiogroup" aria-label="How to add the text">
        {(
          [
            ["file", "Upload a file"],
            ["text", "Paste text"],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="flex items-center gap-2">
            <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} disabled={disabled} className="size-4 accent-primary" />
            {label}
          </label>
        ))}
      </div>
      {mode === "file" ? (
        <>
          <Label htmlFor={`${id}-file`} className="sr-only">
            {fileLabel}
          </Label>
          <Input id={`${id}-file`} name="file" type="file" accept={ACCEPT} disabled={disabled} />
          <p className="text-xs text-muted-foreground">PDF, Word (.docx) or plain text, up to 50 MB.</p>
        </>
      ) : (
        <>
          <Label htmlFor={`${id}-text`} className="sr-only">
            {textLabel}
          </Label>
          <Textarea id={`${id}-text`} name="text" rows={8} placeholder={placeholder} disabled={disabled} className="max-h-96 font-mono text-xs" />
        </>
      )}
    </div>
  );
}

/** The chosen file, or the pasted text as a file. Returns a message when there's nothing usable. */
export function readFileOrText(form: FormData): File | string {
  if (form.get("mode") === "text") {
    const text = String(form.get("text") ?? "").trim();
    return text ? new File([text], "pasted-text.txt", { type: "text/plain" }) : "Paste the text first.";
  }
  return checkFile(form.get("file"));
}

/** The file, ready to upload, or a message saying why it can't be. */
export function checkFile(file: FormDataEntryValue | null): File | string {
  if (!(file instanceof File) || file.size === 0) return "Choose a file to upload.";
  if (file.size > MAX_UPLOAD_BYTES) return "Files can be up to 50 MB.";
  const type = file.type || (file.name.toLowerCase().endsWith(".txt") ? "text/plain" : "");
  if (!(DOCUMENT_MIME_TYPES as readonly string[]).includes(type)) return "Upload a PDF, Word (.docx) or plain-text file.";
  return type === file.type ? file : new File([file], file.name, { type });
}

/** Uploads straight to storage; policies there check who may write to the folder. */
export async function uploadLibraryFile(path: string, uploadId: string, file: File): Promise<{ input: UploadInput } | { error: string }> {
  const { error } = await createClient().storage.from(LIBRARY_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
  if (error) return { error: `Upload failed: ${error.message}` };
  return { input: { uploadId, fileName: file.name, mimeType: file.type as UploadInput["mimeType"], sizeBytes: file.size } };
}
