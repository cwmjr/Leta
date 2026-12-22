"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ClockIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { VideoPlayer, type PlayerHandle } from "@/components/scenario/video-player";
import { AddButton, AnswerSection, RemoveButton, replace } from "@/components/studio/bits";
import { MarkdownField } from "@/components/studio/markdown-field";
import { toClock, toSeconds } from "@/lib/clock";
import { newBlockId, youtubeIdFrom } from "@/lib/learn/blocks";
import type { Media, Scenario } from "@/lib/scenarios/content";
import type { PlayableVideo } from "@/lib/scenarios/types";
import type { ScenarioOptions } from "./task-forms";

type Props = {
  scenario: Scenario;
  videos: ScenarioOptions["videos"];
  onChange: (scenario: Scenario) => void;
  watch: (videoId: string) => Promise<PlayableVideo>;
};

/** A time in the video, typed like 1:05. */
function ClockInput({ value, onChange, ...props }: Omit<React.ComponentProps<typeof Input>, "value" | "onChange"> & { value: number | null; onChange: (seconds: number | null) => void }) {
  const [text, setText] = useState(toClock(value));
  // Keep what's being typed, but follow a change made elsewhere.
  const shown = toSeconds(text) === value ? text : toClock(value);
  return (
    <Input
      value={shown}
      placeholder="1:05"
      onChange={(e) => {
        setText(e.target.value);
        onChange(toSeconds(e.target.value));
      }}
      {...props}
    />
  );
}

function MediaForm({ media, videos, onChange }: { media: Media; videos: Props["videos"]; onChange: (media: Media) => void }) {
  const id = useId();
  const [link, setLink] = useState(media.type === "youtube" && media.youtubeId ? `https://youtu.be/${media.youtubeId}` : "");
  const bad = link.trim() !== "" && !youtubeIdFrom(link);
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_7rem_7rem]">
      {media.type === "youtube" ? (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-l`}>YouTube link</Label>
          <Input
            id={`${id}-l`}
            value={link}
            aria-invalid={bad}
            placeholder="https://www.youtube.com/watch?v=…"
            onChange={(e) => {
              setLink(e.target.value);
              onChange({ ...media, youtubeId: youtubeIdFrom(e.target.value) ?? "" });
            }}
          />
          {bad && <p className="text-xs text-destructive">That isn&apos;t a link to a YouTube video.</p>}
        </div>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-v`}>Footage</Label>
          <NativeSelect id={`${id}-v`} value={media.videoId} onChange={(e) => onChange({ ...media, videoId: e.target.value })}>
            <option value="">Choose from your library</option>
            {media.videoId && !videos.some((v) => v.id === media.videoId) && <option value={media.videoId}>One that&apos;s been deleted</option>}
            {videos.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title}
              </option>
            ))}
          </NativeSelect>
          {videos.length === 0 && <p className="text-xs text-muted-foreground">An agency admin uploads footage under Admin › Library › Footage.</p>}
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-s`}>Starts at</Label>
        <ClockInput id={`${id}-s`} value={media.start} onChange={(start) => onChange({ ...media, start })} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-e`}>Ends at</Label>
        <ClockInput id={`${id}-e`} value={media.end} placeholder="4:30" onChange={(end) => onChange({ ...media, end })} />
      </div>
    </div>
  );
}

/** The video's transcript and timeline: where AI and reviewers get the facts that trainees get by watching. */
function VideoNotes({ scenario, videos, onChange, watch }: Props) {
  const { content, keys } = scenario;
  const media = content.media!;
  const player = useRef<PlayerHandle>(null);
  const [video, setVideo] = useState<PlayableVideo | null>(null);
  const footageId = media.type === "footage" ? media.videoId : "";
  const id = useId();
  useEffect(() => {
    if (!footageId) return;
    let current = true;
    watch(footageId).then((v) => current && setVideo(v), () => current && setVideo({ missing: true }));
    return () => {
      current = false;
    };
  }, [footageId, watch]);
  const set = (change: Partial<typeof keys>) => onChange({ content, keys: { ...keys, ...change } });
  const aiAllowed = media.type === "youtube" || videos.find((v) => v.id === media.videoId)?.aiAllowed;
  return (
    <AnswerSection label="Only staff see this">
      <p className="text-sm text-muted-foreground">
        {aiAllowed
          ? "The video itself isn't watched. The tasks and answers are drafted from what you put here, so include everything they depend on."
          : "This footage's notes aren't cleared for drafting, so what you put here isn't used for that. It's for whoever reviews the work."}
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        <VideoPlayer ref={player} media={media} video={footageId ? video : null} />
        <div className="space-y-2">
          <p className="text-sm font-medium">What happens when</p>
          <ul className="max-h-80 space-y-2 overflow-y-auto">
            {keys.timeline.map((t, i) => (
              <li key={t.id} className="flex items-start gap-2">
                <ClockInput aria-label={`Time of event ${i + 1}`} className="w-20" value={t.at} onChange={(at) => set({ timeline: replace(keys.timeline, t, { at }) })} />
                <Textarea aria-label={`Event ${i + 1}`} rows={1} maxLength={2000} value={t.text} placeholder="The driver says he found the bag" onChange={(e) => set({ timeline: replace(keys.timeline, t, { text: e.target.value }) })} />
                <RemoveButton label={`Remove event ${i + 1}`} onClick={() => set({ timeline: keys.timeline.filter((x) => x !== t) })} />
              </li>
            ))}
          </ul>
          <Button type="button" variant="outline" size="sm" disabled={keys.timeline.length >= 100} onClick={() => set({ timeline: [...keys.timeline, { id: newBlockId(), at: player.current?.time() ?? null, text: "" }] })}>
            <ClockIcon aria-hidden />
            Add what&apos;s happening now
          </Button>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-t`}>Transcript</Label>
        <Textarea id={`${id}-t`} rows={5} maxLength={60000} value={keys.transcript} className="max-h-[50dvh]" placeholder="Paste what's said, with who says it." onChange={(e) => set({ transcript: e.target.value })} />
        <p className="text-xs text-muted-foreground">Trainees don&apos;t see this. If someone taking the test can&apos;t hear the video, add its words as an exhibit too.</p>
      </div>
    </AnswerSection>
  );
}

const KINDS = [
  { id: "", label: "In writing only" },
  { id: "youtube", label: "A YouTube video" },
  { id: "footage", label: "Our own footage" },
] as const;

/** What the trainee is told and shown. */
export function FactsForm(props: Props) {
  const { scenario, videos, onChange } = props;
  const { content, keys } = scenario;
  const id = useId();
  const set = (change: Partial<typeof content>) => onChange({ keys, content: { ...content, ...change } });
  const kind = content.media?.type ?? "";
  return (
    <div className="space-y-5">
      <MarkdownField label="Briefing" value={content.briefing} rows={3} plain hint="Who the trainee is, when and where, and what they were sent to. They read it first." onChange={(briefing) => set({ briefing })} />
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">How they get the facts</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {KINDS.map((k) => (
            <label key={k.id} className="flex items-center gap-2">
              <input
                type="radio"
                name={`${id}-kind`}
                className="size-4 accent-primary"
                checked={kind === k.id}
                onChange={() => set({ media: k.id === "" ? null : k.id === "youtube" ? { type: "youtube", youtubeId: "", start: null, end: null } : { type: "footage", videoId: "", start: null, end: null } })}
              />
              {k.label}
            </label>
          ))}
        </div>
      </fieldset>
      {content.media && (
        <>
          <MediaForm key={content.media.type} media={content.media} videos={videos} onChange={(media) => set({ media })} />
          <VideoNotes {...props} />
        </>
      )}
      <MarkdownField
        label={content.media ? "Facts the video doesn't show (optional)" : "The facts"}
        value={content.narrative}
        rows={content.media ? 3 : 12}
        plain
        hint="What the officer sees, hears and is told, in order and with times. Leave the conclusions to the trainee. Use made-up people and places only."
        onChange={(narrative) => set({ narrative })}
      />
      <div className="space-y-2">
        <p className="text-sm font-medium">Exhibits</p>
        {content.exhibits.map((e, i) => (
          <div key={e.id} className="space-y-2 rounded-lg border p-3">
            <div className="flex items-center gap-2">
              <Input aria-label={`Name of exhibit ${i + 1}`} value={e.title} maxLength={160} placeholder="Dispatch log" onChange={(x) => set({ exhibits: replace(content.exhibits, e, { title: x.target.value }) })} />
              <RemoveButton label={`Remove ${e.title || `exhibit ${i + 1}`}`} onClick={() => set({ exhibits: content.exhibits.filter((y) => y !== e) })} />
            </div>
            <Textarea aria-label={`Text of ${e.title || `exhibit ${i + 1}`}`} rows={4} maxLength={20000} value={e.body} className="max-h-[50dvh] font-mono text-xs" onChange={(x) => set({ exhibits: replace(content.exhibits, e, { body: x.target.value }) })} />
          </div>
        ))}
        <AddButton disabled={content.exhibits.length >= 20} onClick={() => set({ exhibits: [...content.exhibits, { id: newBlockId(), title: "", body: "" }] })}>
          Add an exhibit
        </AddButton>
        <p className="text-xs text-muted-foreground">Papers the officer could look at: a dispatch log, a witness statement, a records check.</p>
      </div>
    </div>
  );
}
