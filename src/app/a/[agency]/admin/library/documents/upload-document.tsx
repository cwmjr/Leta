"use client";

import { useRef, useState, useTransition } from "react";
import { Loader2Icon, UploadIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ChoiceGroup } from "@/components/forms/choice-group";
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
  docType,
  after,
  label = "Upload document",
}: {
  agencyId: string;
  record: (input: DocumentInput) => Promise<ActionState>;
  /** Indexes the document for search straight after it's recorded. */
  index: (id: string) => Promise<ActionState>;
  /** Every document uploaded here is of this kind: the choice isn't shown, and title, version and date are tucked away. */
  docType?: StandardsDocType;
  /** What happens once it's been read, like AI setting up the library from it, and what to say meanwhile. */
  after?: { doing: string; run: (id: string) => Promise<ActionState> };
  label?: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState<"upload" | "index" | "after">("upload");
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

    setState({ ok: false });
    setStep("upload");
    startTransition(async () => {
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
        docType: docType ?? (String(form.get("docType")) as StandardsDocType),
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
      if (!indexed.ok) return setState({ ok: false, message: `Uploaded, but indexing didn't finish: ${indexed.message ?? "try again from the list."}` });
      if (!after) return void toast.success(indexed.message ?? "Indexed.");
      setStep("after");
      const done = await after.run(id).catch((): ActionState => ({ ok: false, message: "The connection was lost. Reload the page to see what was done." }));
      if (done.ok) toast.success(done.message ?? "Done.");
      else setState({ ok: false, message: done.message ?? "That didn't finish. Try again." });
    });
  }

  const details = (
    // Build gives the form half a page, so the title has a row of its own there.
    <div className={docType ? "grid gap-4 sm:grid-cols-2" : "grid gap-4 md:grid-cols-[2fr_1fr_1fr]"}>
      <div className={docType ? "space-y-2 sm:col-span-2" : "space-y-2"}>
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
  );

  return (
    // In Build it sits in a card of its own already.
    <form ref={formRef} onSubmit={onSubmit} className={docType ? "space-y-4" : "space-y-4 rounded-xl border bg-card p-4"}>
      {docType ? (
        <>
          <div className="space-y-2">
            <Label htmlFor="doc-file">File</Label>
            <Input id="doc-file" name="file" type="file" accept={ACCEPT} required disabled={pending} />
            <p className="text-xs text-muted-foreground">PDF, Word (.docx) or plain text, up to 50 MB.</p>
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">Title, version and date (optional)</summary>
            <div className="mt-3">{details}</div>
          </details>
        </>
      ) : (
        <>
          <div className="space-y-2">
            <Label htmlFor="doc-file">File</Label>
            <Input id="doc-file" name="file" type="file" accept={ACCEPT} required disabled={pending} />
            <p className="text-xs text-muted-foreground">PDF, Word (.docx) or plain text, up to 50 MB.</p>
          </div>
          <ChoiceGroup
            legend="What it is"
            name="docType"
            defaultValue="policy"
            disabled={pending}
            className="grid-cols-2 sm:grid-cols-4"
            choices={(Object.keys(DOC_TYPE_LABELS) as StandardsDocType[]).map((t) => ({ value: t, label: DOC_TYPE_LABELS[t] }))}
          />
          {details}
        </>
      )}
      <FormMessage state={state} />
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <UploadIcon aria-hidden />}
        {pending ? (step === "after" && after ? after.doing : step === "index" ? "Reading it…" : "Uploading…") : label}
      </Button>
      {pending && step === "after" && <p className="text-xs text-muted-foreground" aria-live="polite">This usually takes one to three minutes. Keep this page open.</p>}
    </form>
  );
}
