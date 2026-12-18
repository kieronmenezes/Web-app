"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { DirectMock } from "./FeatureTabs";

/** Home page: a grid of big tiles, one per thing TrustiHost does, each with a real screen from the app. */
/** `video`: a screen recording in /public/videos. Tapping the tile plays it; tiles without one open the tool's page. */
type Tile = { key: string; title: string; text: string; href: string; img?: string; alt?: string; dark?: boolean; big?: boolean; narrow?: boolean; visual?: React.ReactNode; video?: string };

const TILES: Tile[] = [
  { key: "connect", title: "Host Connect", text: "Can't take a booking? Pass it to a trusted local host and earn a referral fee.", href: "/platform/connect", img: "/showcase/pass-on.webp", alt: "Passing on a booking in TrustiHost: dates, guests, needs and your referral fee", dark: true, big: true, narrow: true },
  { key: "best", title: "Best Bookings", text: "Listed a home more than once? Every booking lands in the best one, so nothing clashes.", href: "/#demo", img: "/showcase/best.webp", alt: "Best Bookings timeline placing each booking in the best duplicate listing", big: true },
  { key: "channels", title: "Channel manager", text: "Every booking site. One calendar.", href: "/platform/channels", img: "/showcase/calendar.webp", alt: "TrustiHost calendar showing every listing and booking side by side" },
  { key: "inbox", title: "Inbox", text: "Every guest message, from every site, in one place.", href: "/platform/inbox", img: "/showcase/inbox-sites.webp", alt: "TrustiHost inbox with Airbnb, Booking.com, Vrbo and direct conversations together" },
  { key: "whatsapp", title: "WhatsApp", text: "Chat with guests and your team on WhatsApp, right next to your bookings.", href: "/platform/whatsapp", img: "/showcase/whatsapp.webp", alt: "WhatsApp messages inside TrustiHost" },
  { key: "cleaning", title: "Cleaning", text: "Every check-out books the clean, with a room-by-room checklist and video.", href: "/platform/cleaning", img: "/showcase/checklist.webp", alt: "Cleaner's checklist in TrustiHost with a video walkthrough step" },
  { key: "maintenance", title: "Maintenance", text: "Guests report faults in seconds. Your team knows straight away.", href: "/platform/maintenance", img: "/showcase/guest-report.webp", alt: "Guest screen asking what's not working, with tiles for Wi-Fi, heating, leaks and more", narrow: true },
  { key: "onboarding", title: "Onboarding", text: "Take on a property with every certificate and detail in one place.", href: "/platform/onboarding", img: "/showcase/onboarding.webp", alt: "Property onboarding with safety and compliance checklist" },
  { key: "agent", title: "Trusti Agent", text: "Better listing photos and captions. You approve before anything changes.", href: "/#demo", img: "/showcase/agent.webp", alt: "Trusti Agent suggesting the cover photo, order and captions for a listing", narrow: true },
  { key: "today", title: "Your day, sorted", text: "Check-ins, check-outs, cleans and enquiries at a glance.", href: "/#demo", img: "/showcase/home.webp", alt: "TrustiHost home screen with today's check-ins, check-outs and cleans", dark: true },
  { key: "direct", title: "Direct bookings", text: "Your own booking website. No commission.", href: "/platform/direct", visual: <div className="ft-screen ht-mock"><DirectMock /></div> },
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
            <article key={t.key} className={`ht-tile${t.dark ? " dark" : ""}${t.big ? " big" : ""}${t.narrow ? " narrow" : ""}`}>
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
