"use client";
import Link from "next/link";
import { useRef, useState } from "react";

export type Card = { slug: string; title: string; city: string; sleeps: number | null; bedrooms: number | null; bathrooms: number | null; photos: string[]; tags: string[]; price: string | null; note?: string | null };

/** A listing with a swipeable photo strip, its key facts and a few amenity tags. */
export function ListingCard({ c, href }: { c: Card; href: string }) {
  const strip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const go = (d: number) => { const el = strip.current; if (!el) return; el.scrollTo({ left: el.clientWidth * Math.max(0, Math.min(c.photos.length - 1, at + d)), behavior: "smooth" }); };
  const facts = [c.sleeps && `${c.sleeps} guests`, c.bedrooms !== null && (c.bedrooms === 0 ? "Studio" : `${c.bedrooms} bedroom${c.bedrooms === 1 ? "" : "s"}`), c.bathrooms && `${c.bathrooms} bathroom${c.bathrooms === 1 ? "" : "s"}`].filter(Boolean) as string[];
  return (
    <article className="st-card">
      <div className="st-card-img">
        {c.photos.length ? <>
          <div className="st-strip" ref={strip} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}>
            {c.photos.map((p, i) => <Link key={p} href={href} tabIndex={i ? -1 : 0} aria-label={i ? undefined : c.title}><img src={p} alt="" loading="lazy" /></Link>)}
          </div>
          {c.photos.length > 1 && <>
            {at > 0 && <button type="button" className="st-arrow l" onClick={() => go(-1)} aria-label="Previous photo">‹</button>}
            {at < c.photos.length - 1 && <button type="button" className="st-arrow r" onClick={() => go(1)} aria-label="Next photo">›</button>}
            <span className="st-dots" aria-hidden="true">{c.photos.map((p, i) => <i key={p} className={i === at ? "on" : ""} />)}</span>
          </>}
        </> : <Link href={href} className="st-noimg" aria-label={c.title}>{c.title.slice(0, 1)}</Link>}
      </div>
      <Link href={href} className="st-card-body">
        <h3>{c.title}</h3>
        <p className="st-facts">{facts.join(" · ")}{c.city ? <span className="st-muted"> · {c.city}</span> : null}</p>
        {c.tags.length > 0 && <ul className="st-tags">{c.tags.map((t) => <li key={t}>{t}</li>)}</ul>}
        {(c.price || c.note) && <p className="st-price">{c.price && <><b>{c.price}</b> / night</>}{c.note && <span className="st-muted"> {c.note}</span>}</p>}
      </Link>
    </article>
  );
}
