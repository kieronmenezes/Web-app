"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AgentDemo, CleaningDemo, DirectSiteDemo, MaintenanceDemo, OnboardingDemo, WhatsAppDemo } from "./HomeDemos";
import PassDemo from "./PassDemo";

/** Home page: a grid of big tiles, one per thing TrustiHost does, each with a real screen from the app. */
/** `video`: a screen recording in /public/videos. Tapping the tile plays it; tiles without one open the tool's page. */
type Tile = { key: string; title: string; text: string; href: string; img?: string; alt?: string; dark?: boolean; big?: boolean; narrow?: boolean; tint?: string; visual?: React.ReactNode; video?: string };

const TILES: Tile[] = [
  { key: "connect", title: "Host Connect", text: "Never turn a booking away. Pass it on, get paid.", href: "/platform/connect", dark: true, big: true, visual: <PassDemo /> },
  { key: "best", title: "Best Bookings", text: "Listed a home more than once? Every booking lands in the best one, so nothing clashes.", href: "/#demo", img: "/showcase/best.webp", alt: "Best Bookings timeline placing each booking in the best duplicate listing", big: true },
  { key: "channels", title: "Channel manager", text: "Every booking site. One calendar.", href: "/platform/channels", img: "/showcase/calendar.webp", alt: "TrustiHost calendar showing every listing and booking side by side" },
  { key: "inbox", title: "Inbox", text: "Every guest message, from every site, in one place.", href: "/platform/inbox", img: "/showcase/inbox-sites.webp", alt: "TrustiHost inbox with Airbnb, Booking.com, Vrbo and direct conversations together" },
  { key: "whatsapp", title: "WhatsApp", text: "Guests and your team on WhatsApp, right next to every booking.", href: "/platform/whatsapp", tint: "green", visual: <WhatsAppDemo /> },
  { key: "cleaning", title: "Cleaning", text: "Every check-out books the clean. Watch it go from dirty to guest ready, room by room.", href: "/platform/cleaning", tint: "sky", visual: <CleaningDemo /> },
  { key: "maintenance", title: "Maintenance", text: "Guests report it in seconds. Simple fixes first, your engineer next.", href: "/platform/maintenance", tint: "peach", visual: <MaintenanceDemo /> },
  { key: "onboarding", title: "Onboarding", text: "Taking on a rent-to-rent? The landlord sends every certificate through one link.", href: "/platform/onboarding", tint: "mint", visual: <OnboardingDemo /> },
  { key: "agent", title: "Trusti Agent", text: "Reorders your photos and writes the captions. Every 2 weeks, so your listing stays fresh.", href: "/#demo", tint: "lilac", visual: <AgentDemo /> },
  { key: "today", title: "Your day, sorted", text: "Check-ins, check-outs, cleans and enquiries at a glance.", href: "/#demo", img: "/showcase/home.webp", alt: "TrustiHost home screen with today's check-ins, check-outs and cleans", dark: true },
  { key: "direct", title: "Direct bookings", text: "Your own booking website, with your name on it. Guests pay you direct, no commission.", href: "/platform/direct", tint: "sunset", visual: <DirectSiteDemo /> },
];

export default function HomeTiles() {
  const [playing, setPlaying] = useState<Tile | null>(null);
  return (
    <section className="ht" id="solutions" aria-label="What TrustiHost does">
      <div className="ht-grid">
        {TILES.map((t) => {
          const visual = t.img
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={t.img} alt={t.alt} loading="lazy" width={1365} height={1043} />
            : t.visual;
          return (
            <article key={t.key} className={`ht-tile${t.dark ? " dark" : ""}${t.big ? " big" : ""}${t.narrow ? " narrow" : ""}${t.tint ? ` tint-${t.tint}` : ""}${t.visual ? " has-demo" : ""}`}>
              <h2>{t.title}</h2>
              <p>{t.text}</p>
              <div className="ht-btns">
                <Link className="ht-btn" href={t.href}>Learn more</Link>
                <Link className="ht-btn ghost" href="/signup">Get started</Link>
              </div>
              {t.video
                ? <button type="button" className="ht-visual ht-play" onClick={() => setPlaying(t)} aria-label={`Watch ${t.title}`}>{visual}<span className="ht-watch" aria-hidden="true">▶ Watch</span></button>
                : <Link className="ht-visual" href={t.href} aria-label={`Learn more about ${t.title}`} tabIndex={-1}>{visual}</Link>}
            </article>
          );
        })}
      </div>
      {playing?.video && <VideoBox tile={playing} onClose={() => setPlaying(null)} />}
    </section>
  );
}

function VideoBox({ tile, onClose }: { tile: Tile; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="ht-dlg" onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }} aria-label={tile.title}>
      <div className="ht-dlg-in">
        <div className="ht-dlg-top"><b>{tile.title}</b><button type="button" onClick={() => ref.current?.close()} aria-label="Close">✕</button></div>
        {tile.video
          ? <video src={tile.video} poster={tile.img} controls autoPlay playsInline />
          : <div className="ht-soon">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {tile.img ? <img src={tile.img} alt={tile.alt} /> : <div className="ht-soon-vis">{tile.visual}</div>}
              <p><b>Video coming soon.</b> {tile.text}</p>
            </div>}
        <div className="ht-btns"><Link className="ht-btn" href={tile.href}>Learn more</Link><Link className="ht-btn ghost" href="/signup">Get started</Link></div>
      </div>
    </dialog>
  );
}
