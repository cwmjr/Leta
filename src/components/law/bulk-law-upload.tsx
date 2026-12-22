"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Loader2Icon, UploadIcon } from "lucide-react";
import { RunProgress, type RunItem } from "@/components/build/run-progress";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addLawFile, finishLawSource, splitLawSource } from "@/lib/law/actions";
import { lawFilePath, lawPaths } from "@/lib/law/paths";
import { ACCEPT, checkFile, uploadLibraryFile } from "./file-or-text";

/** A file and how far it got, so trying again picks up there and doesn't add it twice. */
type Job = { key: string; file: File; id: string; added: boolean };

/**
 * Uploads any number of codes and ordinance books. Each is named from its own first pages, split into sections, then
 * made searchable by meaning a few hundred sections at a time, all from this page.
 */
export function BulkLawUpload({ slug, agencyId }: { slug: string | null; agencyId: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<RunItem[]>([]);
  const [running, setRunning] = useState(false);
  const [chosen, setChosen] = useState(0);
  const set = (key: string, change: Partial<RunItem>) => setItems((all) => all.map((i) => (i.key === key ? { ...i, ...change } : i)));

  /** Takes one file as far as it goes. Everything it does is saved as it's done. */
  async function run(job: Job) {
    const { key } = job;
    const fail = (message: string, again = true) =>
      set(key, {
        state: "failed",
        message,
        action: again ? (
          <Button type="button" size="sm" variant="outline" onClick={() => void start([job])}>
            Retry
          </Button>
        ) : undefined,
      });
    try {
      if (!job.added) {
        const file = checkFile(job.file);
        if (typeof file === "string") return fail(file, false);
        set(key, { state: "doing", message: "Uploading…", action: undefined });
        job.id = crypto.randomUUID();
        const uploadId = crypto.randomUUID();
        const upload = await uploadLibraryFile(lawFilePath(agencyId, job.id, uploadId, file.name), uploadId, file);
        if ("error" in upload) return fail(upload.error);
        set(key, { message: "Seeing what it is…" });
        const added = await addLawFile(slug, job.id, upload.input);
        if (!added.ok) return fail(added.message ?? "That didn't work.");
        job.added = true;
        set(key, { label: added.title ?? file.name });
      }
      const open = (
        <Link href={lawPaths(slug).source(job.id)} className={buttonVariants({ size: "sm", variant: "outline" })}>
          Open
        </Link>
      );
      set(key, { state: "doing", message: "Splitting it into sections…", action: undefined });
      const split = await splitLawSource(slug, job.id);
      if (!split.ok) return set(key, { state: "failed", message: split.message, action: open });
      const first = split.samples?.map((s) => [s.citation, s.heading].filter(Boolean).join(" ")).join("; ");
      const result = `${split.message}, starting with ${first}.${split.check ? ` ${split.check}` : ""}`;
      let note = "";
      for (let left = split.toEmbed ?? 0; left > 0; ) {
        set(key, { message: `${result} Adding search by meaning, ${left.toLocaleString("en-US")} to go…`, action: open });
        const next = await finishLawSource(slug, job.id);
        note = next.message ?? "";
        left = next.ok ? next.left : 0;
      }
      set(key, { state: "done", message: [result, note].filter(Boolean).join(" "), action: open });
    } catch {
      fail("The connection was lost.");
    }
  }

  async function start(list: Job[]) {
    setRunning(true);
    for (const job of list) await run(job);
    setRunning(false);
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const added = [...(input.current?.files ?? [])].map((file) => ({ key: crypto.randomUUID(), file, id: "", added: false }));
    if (!added.length) return;
    setItems((all) => [...all.filter((i) => i.state !== "done"), ...added.map((j) => ({ key: j.key, label: j.file.name, state: "waiting" as const }))]);
    e.currentTarget.reset();
    setChosen(0);
    void start(added);
  }

  return (
    <div className="space-y-3">
      <form onSubmit={onSubmit} className="space-y-3">
        <div className="space-y-2">
          <Label htmlFor="bulk-law">Files</Label>
          <Input ref={input} id="bulk-law" type="file" multiple accept={ACCEPT} required disabled={running} onChange={(e) => setChosen(e.target.files?.length ?? 0)} />
          <p className="text-xs text-muted-foreground">Choose as many as you like: PDF, Word (.docx) or plain text, up to 50 MB each. A whole code or ordinance book in one file is split into its sections.</p>
        </div>
        <Button type="submit" disabled={running}>
          {running ? <Loader2Icon className="animate-spin" aria-hidden /> : <UploadIcon aria-hidden />}
          {running ? "Working on it…" : chosen > 1 ? `Upload ${chosen} files` : "Upload"}
        </Button>
        {running && <p className="text-xs text-muted-foreground">Keep this page open. A large book can take several minutes, and each part is saved as it&apos;s done.</p>}
      </form>
      {items.length > 0 && <RunProgress items={items} label="Law files" />}
    </div>
  );
}
