"use client";
import { useEffect, useRef, useState } from "react";
import { AREAS } from "@/lib/guest-issues";

/*
 * Product illustrations for the marketing site, drawn in HTML so they stay sharp on every screen.
 * All names and bookings are sample data, not real customers.
 */

const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Sets --p (0 → 1) on the element as it travels up through the viewport, for gentle scroll effects. */
export function useScrollProgress<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced()) { el?.style.setProperty("--p", "1"); return; }
    let raf = 0;
    const update = () => {
      raf = 0;
      const r = el.getBoundingClientRect(), vh = window.innerHeight;
      const p = Math.min(1, Math.max(0, (vh - r.top) / (vh * 0.9)));
      el.style.setProperty("--p", p.toFixed(3));
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, []);
  return ref;
}

export function MacWindow({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="sx-mac" aria-hidden="true">
      <div className="sx-mac-bar"><i /><i /><i /><span>{title}</span></div>
      <div className="sx-mac-body">{children}</div>
    </div>
  );
}

export function Phone({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`sx-phone ${className}`} aria-hidden="true">
      <div className="sx-island" />
      <div className="sx-screen">{children}</div>
    </div>
  );
}

const CH = {
  airbnb: { label: "Airbnb", c: "#ff385c" },
  booking: { label: "Booking.com", c: "#1a5fd6" },
  vrbo: { label: "Vrbo", c: "#1c2f6b" },
  direct: { label: "Direct", c: "#b8913f" },
  expedia: { label: "Expedia", c: "#f5b400" },
};
type Ch = keyof typeof CH;
const BOARD: { name: string; city: string; stays: [number, number, Ch, string][] }[] = [
  { name: "Harbour Loft", city: "Brighton", stays: [[0, 3, "airbnb", "J. Moreau"], [4, 4, "booking", "A. Patel"], [9, 4, "airbnb", "S. Kim"]] },
  { name: "Sea View Cottage", city: "Whitby", stays: [[1, 5, "vrbo", "The Okafors"], [7, 3, "direct", "L. Berg"], [11, 3, "booking", "M. Rossi"]] },
  { name: "Old Mill", city: "York", stays: [[0, 2, "booking", "H. Ito"], [3, 6, "airbnb", "C. Silva"], [10, 4, "expedia", "R. Nowak"]] },
  { name: "Camden Flat", city: "London", stays: [[2, 4, "direct", "E. Walsh"], [7, 5, "airbnb", "D. Haddad"]] },
  { name: "Lake Lodge", city: "Windermere", stays: [[0, 6, "airbnb", "The Garcias"], [8, 6, "vrbo", "P. Singh"]] },
];
const DAYS = 14;

/** A multi-calendar with bookings from every channel. */
export function ChannelBoard({ live = true }: { live?: boolean }) {
  const [toast, setToast] = useState(0);
  useEffect(() => {
    if (!live || reduced()) return;
    const t = setInterval(() => setToast((x) => (x + 1) % 3), 3200);
    return () => clearInterval(t);
  }, [live]);
  const days = Array.from({ length: DAYS }, (_, i) => i);
  const wd = ["M", "T", "W", "T", "F", "S", "S"];
  const toasts = [
    { c: "#ff385c", t: "New booking from Airbnb", s: "Harbour Loft · 4 nights · blocked on every channel" },
    { c: "#30d158", t: "Double booking prevented", s: "Booking.com request for taken dates was declined" },
    { c: "#b8913f", t: "Clean scheduled", s: "Old Mill · Fri 11:00 · assigned to Maria" },
  ];
  return (
    <div className="sx-board">
      <div className="sx-board-top">
        <b>December</b>
        <div className="sx-legend">{(Object.keys(CH) as Ch[]).map((k) => <span key={k}><i style={{ background: CH[k].c }} />{CH[k].label}</span>)}</div>
      </div>
      <div className="sx-grid" style={{ ["--days" as string]: DAYS }}>
        <span className="sx-corner" />
        {days.map((d) => <span key={d} className={`sx-day${d % 7 >= 5 ? " we" : ""}`}><small>{wd[d % 7]}</small>{d + 1}</span>)}
        {BOARD.map((r, ri) => (
          <div className="sx-row" key={r.name}>
            <span className="sx-prop"><b>{r.name}</b><small>{r.city}</small></span>
            <div className="sx-lane">
              {r.stays.map(([s, n, ch, guest], bi) => (
                <span key={bi} className="sx-stay" style={{ left: `calc(${(s / DAYS) * 100}% + 2px)`, width: `calc(${(n / DAYS) * 100}% - 4px)`, background: CH[ch].c, animationDelay: `${200 + ri * 120 + bi * 90}ms` }}>
                  <b>{guest}</b><small>{CH[ch].label}</small>
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      {live && <div className="sx-toasts">{toasts.map((x, i) => (
        <div key={i} className={`sx-toast${i === toast ? " on" : ""}`}><i style={{ background: x.c }} /><div><b>{x.t}</b><span>{x.s}</span></div></div>
      ))}</div>}
    </div>
  );
}

/** The guest "How can we help?" screen. */
export function GuestTiles({ count = 9 }: { count?: number }) {
  return (
    <div className="sx-guest">
      <span className="sx-g-prop">Harbour Loft</span>
      <b className="sx-g-h">How can we help?</b>
      <div className="sx-g-search">Type a word, e.g. shower</div>
      <div className="sx-g-tiles">
        {AREAS.slice(0, count).map((a) => (
          <span key={a.key} className="sx-g-tile">
            <i style={{ background: a.tint }}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={a.icon} /></svg></i>
            <small>{a.label.split(" & ")[0].split(",")[0]}</small>
          </span>
        ))}
      </div>
      <span className="sx-g-person">Speak to a person</span>
    </div>
  );
}

/** A guest and the team texting, translated. */
export function ChatMini() {
  return (
    <div className="sx-chat">
      <div className="sx-b them">The shower is only running cold 🥶<small>Priya · Harbour Loft</small></div>
      <div className="sx-b ai">Try running the hot tap in the kitchen for a minute. Is that hot?<small>TrustiHost assistant</small></div>
      <div className="sx-b them">Kitchen is cold too. Boiler shows F28.</div>
      <div className="sx-b me">Thanks Priya. Sam is on the way, arriving about 3pm.<small>Delivered by text</small></div>
    </div>
  );
}

/** A turnover clean checklist. */
export function CleanMini() {
  const items: [string, boolean][] = [["Strip & remake beds", true], ["Bathroom deep clean", true], ["Restock coffee & toiletries", true], ["Video walkthrough", false]];
  return (
    <div className="sx-clean">
      <div className="sx-clean-head"><b>Old Mill · Turnover</b><span>Fri 11:00 · Maria</span></div>
      {items.map(([t, done]) => <div key={t} className={`sx-check${done ? " done" : ""}`}><i />{t}</div>)}
      <div className="sx-progress"><span style={{ width: "75%" }} /></div>
    </div>
  );
}

/** The team inbox, in miniature. */
export function InboxMini() {
  const rows = [
    { t: "Boiler showing F28", p: "Harbour Loft · Priya", s: "Needs reply", c: "#ff6b2c", hot: true },
    { t: "Key safe not opening", p: "Camden Flat · Sam", s: "On the way", c: "#8d6e4c" },
    { t: "Dishwasher won't start", p: "Old Mill · Aisha", s: "Assigned", c: "#f59e0b" },
    { t: "Wi-Fi reset", p: "Lake Lodge · Tom", s: "Fixed by AI", c: "#0a84ff" },
  ];
  return (
    <div className="sx-inbox">
      {rows.map((r) => (
        <div key={r.t} className="sx-in-row">
          <i style={{ background: r.c }} />
          <div><b>{r.t}</b><small>{r.p}</small></div>
          <span className={r.hot ? "hot" : ""}>{r.s}</span>
        </div>
      ))}
    </div>
  );
}
