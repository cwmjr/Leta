"use client";

import { useRef, useState, useTransition } from "react";
import { Loader2Icon, UploadIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FormMessage } from "@/components/forms/form-message";
import { createClient } from "@/lib/supabase/client";
import {
  DOCUMENT_MIME_TYPES,
  LIBRARY_BUCKET,
  MAX_UPLOAD_BYTES,
  documentPath,
} from "@/lib/library/storage";
import { DOC_TYPE_LABELS, type StandardsDocType } from "@/lib/library/types";
import type { ActionState } from "@/lib/types";
import type { DocumentInput } from "./actions";

const ACCEPT = ".pdf,.docx,.txt," + DOCUMENT_MIME_TYPES.join(",");

export function UploadDocumentForm({
  agencyId,
  record,
  index,
}: {
  agencyId: string;
  record: (input: DocumentInput) => Promise<ActionState>;
  /** Indexes the document for search straight after it's recorded. */
  index: (id: string) => Promise<ActionState>;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState<"upload" | "index">("upload");
  const [state, setState] = useState<ActionState>({ ok: false });

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return setState({ ok: false, message: "Choose a file to upload." });
    if (file.size > MAX_UPLOAD_BYTES) return setState({ ok: false, message: "Files can be up to 50 MB." });
    const mimeType = file.type || (file.name.endsWith(".txt") ? "text/plain" : "");
    if (!(DOCUMENT_MIME_TYPES as readonly string[]).includes(mimeType)) {
      return setState({ ok: false, message: "Upload a PDF, Word (.docx) or plain-text file." });
    }

    startTransition(async () => {
      setState({ ok: false });
      setStep("upload");
      const id = crypto.randomUUID();
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from(LIBRARY_BUCKET)
        .upload(documentPath(agencyId, id, file.name), file, { contentType: mimeType, upsert: false });
      if (uploadError) {
        setState({ ok: false, message: `Upload failed: ${uploadError.message}` });
        return;
      }
      const result = await record({
        id,
        title: String(form.get("title") ?? "") || file.name.replace(/\.[^.]+$/, ""),
        docType: String(form.get("docType")) as StandardsDocType,
        versionLabel: String(form.get("versionLabel") ?? ""),
        effectiveOn: String(form.get("effectiveOn") ?? "") || null,
        fileName: file.name,
        mimeType: mimeType as DocumentInput["mimeType"],
        sizeBytes: file.size,
      });
      if (!result.ok) {
        setState(result);
        return;
      }
      toast.success(result.message ?? "Uploaded.");
      formRef.current?.reset();

      setStep("index");
      const indexed = await index(id);
      if (indexed.ok) toast.success(indexed.message ?? "Indexed.");
      else setState({ ok: false, message: `Uploaded, but indexing didn't finish: ${indexed.message ?? "try again from the list."}` });
    });
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-4 rounded-xl border bg-card p-4">
      <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
        <div className="space-y-2">
          <Label htmlFor="doc-file">File</Label>
          <Input id="doc-file" name="file" type="file" accept={ACCEPT} required disabled={pending} />
          <p className="text-xs text-muted-foreground">PDF, Word (.docx) or plain text, up to 50 MB.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="doc-type">Type</Label>
          <NativeSelect id="doc-type" name="docType" defaultValue="policy" disabled={pending}>
            {(Object.keys(DOC_TYPE_LABELS) as StandardsDocType[]).map((t) => (
              <option key={t} value={t}>
                {DOC_TYPE_LABELS[t]}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-[2fr_1fr_1fr]">
        <div className="space-y-2">
          <Label htmlFor="doc-title">Title</Label>
          <Input id="doc-title" name="title" placeholder="Defaults to the file name" disabled={pending} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="doc-version">Version (optional)</Label>
          <Input id="doc-version" name="versionLabel" placeholder="Rev. 2026-03" disabled={pending} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="doc-effective">Effective date (optional)</Label>
          <Input id="doc-effective" name="effectiveOn" type="date" disabled={pending} />
        </div>
      </div>
      <FormMessage state={state} />
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <UploadIcon aria-hidden />}
        {pending ? (step === "index" ? "Reading and indexing…" : "Uploading…") : "Upload document"}
      </Button>
    </form>
  );
}
