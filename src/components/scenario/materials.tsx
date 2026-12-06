"use client";

import { useRef } from "react";
import { ClockIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toClock } from "@/lib/clock";
import { newBlockId } from "@/lib/learn/blocks";
import type { ScenarioContent } from "@/lib/scenarios/content";
import type { PlayableVideo } from "@/lib/scenarios/types";
import type { VideoNote } from "@/lib/scenarios/work";
import { VideoPlayer, type PlayerHandle } from "./video-player";

type Props = {
  content: Pick<ScenarioContent, "briefing" | "media" | "narrative" | "exhibits">;
  video: PlayableVideo | null;
  notes: VideoNote[];
  /** Missing when the work has been handed in. */
  onNotes?: (notes: VideoNote[]) => void;
};

/** What the trainee works from: the briefing, the video or the facts, and any exhibits. */
export function Materials({ content, video, notes, onNotes }: Props) {
  const player = useRef<PlayerHandle>(null);
  return (
    <div className="space-y-5">
      <section aria-label="Briefing" className="rounded-lg bg-muted p-4">
        <p className="text-sm leading-relaxed whitespace-pre-line">{content.briefing}</p>
      </section>
      {content.media && <VideoPlayer ref={player} media={content.media} video={video} />}
      {content.narrative.trim() && (
        <section aria-label="Facts">
          <p className="text-sm leading-relaxed whitespace-pre-line">{content.narrative}</p>
        </section>
      )}
      {content.exhibits.map((e) => (
        <details key={e.id} className="rounded-lg border">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium">{e.title}</summary>
          <p className="border-t px-3 py-3 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">{e.body}</p>
        </details>
      ))}
      {(onNotes || notes.length > 0) && (
        <section aria-labelledby="notes-heading" className="space-y-2">
          <h2 id="notes-heading" className="text-sm font-medium">
            Your Notes <span className="font-normal text-muted-foreground">(not graded)</span>
          </h2>
          <ul className="space-y-2">
            {notes.map((n, i) => (
              <li key={n.id} className="flex items-start gap-2">
                {n.at !== null && (
                  <Button type="button" variant="outline" size="sm" className="tabular-nums" aria-label={`Go to ${toClock(n.at)} in the video`} onClick={() => player.current?.seek(n.at!)}>
                    {toClock(n.at)}
                  </Button>
                )}
                {onNotes ? (
                  <>
                    <Textarea aria-label={`Note ${i + 1}`} rows={1} maxLength={2000} value={n.text} onChange={(e) => onNotes(notes.map((x) => (x === n ? { ...x, text: e.target.value } : x)))} />
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Delete note ${i + 1}`} onClick={() => onNotes(notes.filter((x) => x !== n))}>
                      <Trash2Icon aria-hidden />
                    </Button>
                  </>
                ) : (
                  <p className="pt-1 text-sm whitespace-pre-line">{n.text}</p>
                )}
              </li>
            ))}
          </ul>
          {onNotes && notes.length < 200 && (
            <Button type="button" variant="outline" size="sm" onClick={() => onNotes([...notes, { id: newBlockId(), at: content.media ? (player.current?.time() ?? null) : null, text: "" }])}>
              <ClockIcon aria-hidden />
              {content.media ? "Note this moment" : "Add a note"}
            </Button>
          )}
        </section>
      )}
    </div>
  );
}
