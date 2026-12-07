"use client";
import { useState } from "react";

/** The listing's photos: a large first photo with a strip of the rest, and a full-screen viewer. */
export default function Gallery({ photos, name }: { photos: { url: string; caption: string }[]; name: string }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!photos.length) return null;
  const go = (d: number) => setOpen((i) => (i === null ? null : (i + d + photos.length) % photos.length));
  return (<>
    <div className={`st-gal n${Math.min(photos.length, 5)}`}>
      {photos.slice(0, 5).map((p, i) => (
        <button key={p.url} onClick={() => setOpen(i)} aria-label={`Open photo ${i + 1} of ${photos.length}`}>
          <img src={p.url} alt={p.caption || `${name}, photo ${i + 1}`} loading={i ? "lazy" : "eager"} />
          {i === 0 && photos.length > 1 && <span className="st-count"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor"><rect x="3" y="3" width="8" height="8" rx="2" /><rect x="13" y="3" width="8" height="8" rx="2" /><rect x="3" y="13" width="8" height="8" rx="2" /><rect x="13" y="13" width="8" height="8" rx="2" /></svg>1 / {photos.length}</span>}
          {i === 4 && photos.length > 5 && <span className="st-more">Show all {photos.length} photos</span>}
        </button>
      ))}
    </div>
    {open !== null && (
      <div className="st-viewer" role="dialog" aria-modal="true" aria-label="Photos" onKeyDown={(e) => { if (e.key === "Escape") setOpen(null); if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); }}>
        <button className="st-x" onClick={() => setOpen(null)} autoFocus aria-label="Close">×</button>
        <button className="st-nav l" onClick={() => go(-1)} aria-label="Previous photo">‹</button>
        <figure><img src={photos[open].url} alt={photos[open].caption || name} /><figcaption>{photos[open].caption} <span>{open + 1} / {photos.length}</span></figcaption></figure>
        <button className="st-nav r" onClick={() => go(1)} aria-label="Next photo">›</button>
      </div>
    )}
  </>);
}
