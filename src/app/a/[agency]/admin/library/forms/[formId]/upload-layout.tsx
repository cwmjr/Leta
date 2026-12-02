"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileUpIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormMessage } from "@/components/forms/form-message";
import { createClient } from "@/lib/supabase/client";
import { fieldsFromWidgets } from "@/lib/forms/acroform";
import { RENDER_DPI, renderSource } from "@/lib/forms/render-source";
import {
  FORM_SOURCE_MIME_TYPES,
  LIBRARY_BUCKET,
  MAX_UPLOAD_BYTES,
  formUploadFolder,
} from "@/lib/library/storage";
import type { ActionState } from "@/lib/types";
import type { NewVersionInput } from "../actions";

type Create = (input: NewVersionInput) => Promise<ActionState & { versionId?: string }>;

/**
 * Upload a blank form: the browser renders each page to an image, reads any fillable fields out
 * of the PDF, uploads everything to the agency's folder, then the server records a draft.
 */
export function UploadLayout({
  agencyId,
  formId,
  editorBase,
  create,
}: {
  agencyId: string;
  formId: string;
  editorBase: string;
  create: Create;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [progress, setProgress] = useState("");
  const [state, setState] = useState<ActionState>({ ok: false });

  function onFile(file: File | undefined) {
    if (!file) return;
    if (!(FORM_SOURCE_MIME_TYPES as readonly string[]).includes(file.type)) {
      return setState({ ok: false, message: "Upload a PDF, PNG or JPEG." });
    }
    if (file.size > MAX_UPLOAD_BYTES) return setState({ ok: false, message: "Files can be up to 50 MB." });

    startTransition(async () => {
      setState({ ok: false });
      try {
        const rendered = await renderSource(file, setProgress);
        const fields = fieldsFromWidgets(rendered.widgets);

        const uploadId = crypto.randomUUID();
        const folder = formUploadFolder(agencyId, formId, uploadId);
        const sourceExt = file.type === "application/pdf" ? "pdf" : file.type === "image/png" ? "png" : "jpg";
        const supabase = createClient();
        const storage = supabase.storage.from(LIBRARY_BUCKET);

        setProgress("Uploading the original…");
        const source = await storage.upload(`${folder}/source.${sourceExt}`, file, { contentType: file.type });
        if (source.error) throw new Error(source.error.message);
        if (rendered.kind === "pdf") {
          for (const [i, page] of rendered.pages.entries()) {
            setProgress(`Uploading page ${i + 1} of ${rendered.pages.length}…`);
            const res = await storage.upload(`${folder}/page-${i + 1}.png`, page.blob, { contentType: "image/png" });
            if (res.error) throw new Error(res.error.message);
          }
        }

        setProgress("Saving…");
        const result = await create({
          uploadId,
          sourceFileName: file.name,
          sourceKind: rendered.kind,
          sourceExt,
          pages: rendered.pages.map((p) => ({ width: p.width, height: p.height, ext: p.ext })),
          renderDpi: RENDER_DPI,
          fields,
        });
        if (!result.ok || !result.versionId) {
          setState(result);
          return;
        }
        toast.success(result.message ?? "Uploaded.");
        router.push(`${editorBase}/${result.versionId}`);
      } catch (e) {
        setState({ ok: false, message: e instanceof Error ? e.message : "Couldn't read that file." });
      } finally {
        setProgress("");
      }
    });
  }

  return (
    <div className="space-y-3 rounded-xl border border-dashed bg-card p-6">
      <div className="flex items-start gap-3">
        <FileUpIcon className="mt-0.5 size-5 text-primary" aria-hidden />
        <div className="space-y-1">
          <Label htmlFor="layout-file" className="text-base">
            Upload the blank form
          </Label>
          <p className="text-sm text-muted-foreground">
            A PDF works best. If it&apos;s a fillable PDF, its cells are imported automatically; otherwise
            you&apos;ll draw them. A scan or photo (PNG or JPEG) works too. Use a blank copy, never one with
            real information on it.
          </p>
        </div>
      </div>
      <Input
        id="layout-file"
        type="file"
        accept={FORM_SOURCE_MIME_TYPES.join(",")}
        disabled={pending}
        onChange={(e) => onFile(e.target.files?.[0])}
      />
      {pending && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2Icon className="size-4 animate-spin" aria-hidden />
          {progress || "Working…"}
        </p>
      )}
      <FormMessage state={state} />
    </div>
  );
}
