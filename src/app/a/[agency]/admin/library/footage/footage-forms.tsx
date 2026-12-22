"use client";

import { useId, useRef, useState, useTransition } from "react";
import { Loader2Icon, PlayIcon, UploadIcon } from "lucide-react";
import { toast } from "sonner";
import * as tus from "tus-js-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmActionButton } from "@/components/forms/confirm-action-button";
import { FormMessage } from "@/components/forms/form-message";
import { VideoPlayer } from "@/components/scenario/video-player";
import { toClock } from "@/lib/clock";
import { formatBytes } from "@/lib/library/storage";
import { ATTESTATION, FOOTAGE_BUCKET, FOOTAGE_MIME_TYPES, MAX_FOOTAGE_MB, footagePath } from "@/lib/scenarios/footage";
import type { PlayableVideo, VideoAsset } from "@/lib/scenarios/types";
import { createClient } from "@/lib/supabase/client";
import type { ActionState } from "@/lib/types";
import type { FootageDetails, FootageUpload } from "./actions";

/** How long a video is, read from the file itself. */
const durationOf = (file: File) =>
  new Promise<number | null>((resolve) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (value: number | null) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    video.preload = "metadata";
    video.onloadedmetadata = () => done(Number.isFinite(video.duration) ? video.duration : null);
    video.onerror = () => done(null);
    video.src = url;
  });

/**
 * Sends a file straight from the browser to storage in pieces. If the connection drops it carries on where it
 * stopped, also after the page was closed and the same file is chosen again. Returns where the file went.
 */
async function sendFile(agencyId: string, file: File, onProgress: (percent: number) => void): Promise<string> {
  const supabase = createClient();
  let path = footagePath(agencyId, file.name);
  return new Promise((resolve, reject) => {
    const upload = new tus.Upload(file, {
      endpoint: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable`,
      retryDelays: [0, 2_000, 5_000, 10_000, 20_000, 40_000],
      headers: { "x-upsert": "false" },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      metadata: { bucketName: FOOTAGE_BUCKET, objectName: path, contentType: file.type, cacheControl: "3600" },
      // The size Supabase's storage expects.
      chunkSize: 6 * 1024 * 1024,
      // A long upload outlives a session token, so ask for the current one each time.
      onBeforeRequest: async (request) => {
        const { data } = await supabase.auth.getSession();
        request.setHeader("authorization", `Bearer ${data.session?.access_token ?? ""}`);
      },
      onProgress: (sent, total) => onProgress(Math.floor((sent / total) * 100)),
      onSuccess: () => resolve(path),
      onError: reject,
    });
    upload
      .findPreviousUploads()
      .then((previous) => {
        // An unfinished upload of this file to this agency. Its path was chosen back then.
        const mine = previous.find((p) => p.metadata.objectName?.startsWith(`${agencyId}/`));
        if (mine) {
          path = mine.metadata.objectName;
          upload.resumeFromPreviousUpload(mine);
        }
        upload.start();
      })
      .catch(reject);
  });
}

const uploadProblem = (error: unknown) => {
  const status = error instanceof tus.DetailedError ? error.originalResponse?.getStatus() : undefined;
  if (status === 413) return `The storage plan doesn't take files this big. The limit is ${MAX_FOOTAGE_MB} MB.`;
  if (status === 401 || status === 403) return "You don't have permission to upload here. Sign in again and retry.";
  return "The upload stopped. Check your connection, choose the same file again, and it carries on where it left off.";
};

export function UploadFootageForm({ agencyId, record }: { agencyId: string; record: (input: FootageUpload) => Promise<ActionState> }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [state, setState] = useState<ActionState>({ ok: false });
  const [pending, startTransition] = useTransition();

  return (
    <form
      ref={formRef}
      className="space-y-4 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const file = form.get("file");
        if (!(file instanceof File) || !file.size) return setState({ ok: false, message: "Choose a video to upload." });
        if (!(FOOTAGE_MIME_TYPES as readonly string[]).includes(file.type)) return setState({ ok: false, message: "Upload an MP4, WebM or MOV file." });
        if (file.size > MAX_FOOTAGE_MB * 1024 * 1024) return setState({ ok: false, message: `That file is ${formatBytes(file.size)}. The storage plan takes up to ${MAX_FOOTAGE_MB} MB. Trim it or lower its quality.` });
        setState({ ok: false });
        setPercent(0);
        startTransition(async () => {
          try {
            const [duration, path] = await Promise.all([durationOf(file), sendFile(agencyId, file, setPercent)]);
            const result = await record({
              path,
              fileName: file.name,
              mimeType: file.type as FootageUpload["mimeType"],
              duration,
              title: String(form.get("title") ?? "") || file.name.replace(/\.[^.]+$/, ""),
              description: String(form.get("description") ?? ""),
              aiAllowed: form.get("aiAllowed") === "on",
              deleteAfter: String(form.get("deleteAfter") ?? "") || null,
              attested: true,
            });
            setState(result);
            if (result.ok) formRef.current?.reset();
          } catch (error) {
            setState({ ok: false, message: uploadProblem(error) });
          } finally {
            setPercent(null);
          }
        });
      }}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="footage-file">Video</Label>
          <Input id="footage-file" name="file" type="file" accept={FOOTAGE_MIME_TYPES.join(",")} required disabled={pending} />
          <p className="text-xs text-muted-foreground">MP4, WebM or MOV, up to {MAX_FOOTAGE_MB} MB. MP4 plays everywhere.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="footage-title">Name</Label>
          <Input id="footage-title" name="title" maxLength={160} placeholder="Defaults to the file name" disabled={pending} />
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
        <div className="space-y-2">
          <Label htmlFor="footage-description">What it shows (optional)</Label>
          <Textarea id="footage-description" name="description" rows={1} maxLength={2000} disabled={pending} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="footage-until">Delete after (optional)</Label>
          <Input id="footage-until" name="deleteAfter" type="date" disabled={pending} />
        </div>
      </div>
      <fieldset className="space-y-2 rounded-lg border p-3 text-sm">
        <legend className="px-1 font-medium">Before you upload</legend>
        <ul className="list-disc space-y-1 pl-5">
          {ATTESTATION.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
        <label className="flex items-start gap-2 pt-1 font-medium">
          <input type="checkbox" name="attested" required disabled={pending} className="mt-0.5 size-4 accent-primary" />I confirm all of this. My name is recorded with the video.
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" name="aiAllowed" disabled={pending} className="mt-0.5 size-4 accent-primary" />
          <span>
            The transcript and notes we write for it may be used to draft tasks and answers automatically. <span className="text-muted-foreground">The video itself is never used for that.</span>
          </span>
        </label>
      </fieldset>
      <FormMessage state={state} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <UploadIcon aria-hidden />}
          {pending ? (percent === null || percent >= 100 ? "Finishing…" : `Uploading… ${percent}%`) : "Upload footage"}
        </Button>
        {pending && percent !== null && percent < 100 && (
          <>
            <progress className="h-2 w-48 accent-primary" max={100} value={percent} aria-label="Upload progress" />
            <p className="text-xs text-muted-foreground">Keep this page open.</p>
          </>
        )}
      </div>
    </form>
  );
}

type RowProps = {
  video: VideoAsset;
  uses: number;
  overdue: boolean;
  save: (input: FootageDetails) => Promise<ActionState>;
  remove: () => Promise<ActionState>;
  play: () => Promise<PlayableVideo>;
};

export function FootageRow({ video, uses, overdue, save, remove, play }: RowProps) {
  const id = useId();
  const [playing, setPlaying] = useState<PlayableVideo | null>(null);
  const [pending, startTransition] = useTransition();
  const facts = [video.duration_seconds !== null && toClock(Math.round(video.duration_seconds)), formatBytes(video.size_bytes), uses > 0 && `in ${uses} ${uses === 1 ? "scenario" : "scenarios"}`];
  return (
    <li className="space-y-3 px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="min-w-48 flex-1">
          <p className="font-medium">{video.title}</p>
          <p className="text-xs text-muted-foreground">{facts.filter(Boolean).join(" · ")}</p>
        </div>
        {overdue && <Badge variant="destructive">Past its delete date</Badge>}
        <Badge variant="outline">{video.ai_processing_allowed ? "Notes used for drafting" : "Notes not used for drafting"}</Badge>
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => (playing ? setPlaying(null) : startTransition(async () => setPlaying(await play())))}>
          {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <PlayIcon aria-hidden />}
          {playing ? "Close" : "Watch"}
        </Button>
        <ConfirmActionButton label={`Delete ${video.title}`} action={remove} confirm={`Delete "${video.title}"?${uses ? ` ${uses === 1 ? "A scenario uses" : `${uses} scenarios use`} it and will have no video.` : ""} This can't be undone.`} />
      </div>
      {playing && (
        <div className="max-w-2xl">
          <VideoPlayer media={{ type: "footage", videoId: video.id, start: null, end: null }} video={playing} />
        </div>
      )}
      <details>
        <summary className="cursor-pointer text-xs text-muted-foreground">Details</summary>
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            startTransition(async () => {
              const result = await save({ title: String(form.get("title")), description: String(form.get("description") ?? ""), aiAllowed: form.get("aiAllowed") === "on", deleteAfter: String(form.get("deleteAfter") ?? "") || null });
              if (result.ok) toast.success(result.message);
              else toast.error(result.message ?? "Couldn't save.");
            });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_12rem]">
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-t`}>Name</Label>
              <Input id={`${id}-t`} name="title" required maxLength={160} defaultValue={video.title} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-d`}>What it shows</Label>
              <Textarea id={`${id}-d`} name="description" rows={1} maxLength={2000} defaultValue={video.description} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-u`}>Delete after</Label>
              <Input id={`${id}-u`} name="deleteAfter" type="date" defaultValue={video.delete_after ?? ""} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="aiAllowed" defaultChecked={video.ai_processing_allowed} className="size-4 accent-primary" />
            The transcript and notes we write for it may be used to draft tasks and answers automatically
          </label>
          <Button type="submit" size="sm" variant="outline" disabled={pending}>
            Save details
          </Button>
        </form>
      </details>
    </li>
  );
}
