"use client";
import type { VideoItem } from "./client";

/** Plays the videos attached to a report, with a download link for formats a browser can't play. */
export default function Videos({ videos, label }: { videos: VideoItem[]; label: string }) {
  if (!videos.length) return null;
  return (
    <div className="videos">
      {videos.map((v, i) => (
        <figure key={v.id} className="video">
          <video controls playsInline preload="metadata" poster={v.poster ?? undefined} aria-label={`${label} ${i + 1}`}>
            <source src={v.url} type={v.type === "video/quicktime" ? "video/mp4" : v.type} />
            <source src={v.url} type={v.type} />
          </video>
          <figcaption className="small muted"><a href={v.url} target="_blank" rel="noreferrer">Open video {i + 1}</a></figcaption>
        </figure>
      ))}
    </div>
  );
}
