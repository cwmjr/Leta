"use client";

import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Media } from "@/lib/scenarios/content";
import type { PlayableVideo } from "@/lib/scenarios/types";

/** Where the video is, for notes and timelines. The same for YouTube and the agency's own footage. */
export type PlayerHandle = { time: () => number | null; seek: (seconds: number) => void };

type YouTubePlayer = { getCurrentTime?: () => number; seekTo?: (seconds: number, allowSeekAhead: boolean) => void; playVideo?: () => void; destroy?: () => void };
type YouTubeApi = { Player: new (el: HTMLIFrameElement, options: object) => YouTubePlayer };
declare global {
  interface Window {
    YT?: YouTubeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let api: Promise<YouTubeApi> | null = null;
/** YouTube's own script for talking to its player, loaded once and only when there's a YouTube video. */
function youtubeApi(): Promise<YouTubeApi> {
  api ??= new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    const before = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      before?.();
      resolve(window.YT!);
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = () => {
      api = null;
      reject(new Error("YouTube's player script didn't load"));
    };
    document.head.append(script);
  });
  return api;
}

type Props = { media: Media; /** The link to play, for footage. */ video: PlayableVideo | null; ref?: React.Ref<PlayerHandle> };

function YouTube({ media, ref }: { media: Extract<Media, { type: "youtube" }>; ref?: React.Ref<PlayerHandle> }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const player = useRef<YouTubePlayer | null>(null);
  useEffect(() => {
    let gone = false;
    // Without the script the video still plays; only the times for notes are missing.
    youtubeApi()
      .then((yt) => {
        if (!gone && frame.current) player.current = new yt.Player(frame.current, {});
      })
      .catch(() => {});
    return () => {
      gone = true;
      player.current = null;
    };
  }, [media.youtubeId]);
  useImperativeHandle(ref, () => ({
    time: () => {
      const t = player.current?.getCurrentTime?.();
      return typeof t === "number" ? Math.floor(t) : null;
    },
    seek: (s) => {
      player.current?.seekTo?.(s, true);
      player.current?.playVideo?.();
    },
  }));
  const query = new URLSearchParams({ rel: "0", modestbranding: "1", enablejsapi: "1" });
  if (media.start != null) query.set("start", String(media.start));
  if (media.end != null) query.set("end", String(media.end));
  return (
    <iframe
      ref={frame}
      src={`https://www.youtube-nocookie.com/embed/${media.youtubeId}?${query}`}
      title="Scenario video"
      className="size-full"
      allow="encrypted-media; picture-in-picture; fullscreen"
      referrerPolicy="strict-origin-when-cross-origin"
    />
  );
}

function Footage({ media, url, title, ref }: { media: Extract<Media, { type: "footage" }>; url: string; title: string; ref?: React.Ref<PlayerHandle> }) {
  const el = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const start = media.start ?? 0;
  const { end } = media;
  useImperativeHandle(ref, () => ({
    time: () => (el.current ? Math.floor(el.current.currentTime) : null),
    seek: (s) => {
      if (!el.current) return;
      el.current.currentTime = s;
      el.current.play().catch(() => {});
    },
  }));
  if (failed) return <p className="grid size-full place-items-center p-6 text-center text-sm text-white">The video stopped loading. Your work is saved; reload the page to get the video back.</p>;
  return (
    // Hiding the download button only discourages copying. Anyone who can watch a video can record it.
    <video
      ref={el}
      src={url}
      controls
      controlsList="nodownload noremoteplayback"
      disablePictureInPicture
      playsInline
      preload="metadata"
      aria-label={title}
      className="size-full"
      onContextMenu={(e) => e.preventDefault()}
      onError={() => setFailed(true)}
      onLoadedMetadata={(e) => {
        if (start) e.currentTarget.currentTime = start;
      }}
      onTimeUpdate={(e) => {
        const v = e.currentTarget;
        if (end != null && v.currentTime >= end && !v.paused) v.pause();
      }}
    />
  );
}

/** Plays a scenario's video, from YouTube or from the agency's own footage. */
export function VideoPlayer({ media, video, ref }: Props) {
  const footage = media.type === "footage";
  if (footage ? !video || "missing" in video : !media.youtubeId) {
    return <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{footage && video ? "This video isn't in the agency's library any more." : "No video chosen."}</p>;
  }
  return (
    <div className="aspect-video overflow-hidden rounded-lg border bg-black">
      {media.type === "youtube" ? <YouTube key={media.youtubeId} media={media} ref={ref} /> : video && "url" in video && <Footage key={media.videoId} media={media} url={video.url} title={video.title} ref={ref} />}
    </div>
  );
}
