"use client";
import { useEffect, useRef, useState } from "react";

const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Fades and lifts every [data-reveal] element into view as you scroll. The page is fully visible without
 * JavaScript; the hidden starting state only applies once this has run (and never with reduced motion).
 */
export function useReveal() {
  useEffect(() => {
    if (reduced() || !("IntersectionObserver" in window)) return;
    const root = document.documentElement;
    root.classList.add("anim-ready");
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));
    els.forEach((el, i) => { el.style.setProperty("--d", `${(Number(el.dataset.reveal) || 0) * 70}ms`); if (i >= 0) io.observe(el); });
    return () => { io.disconnect(); root.classList.remove("anim-ready"); };
  }, []);
}

/** A number that rolls smoothly to its new value. */
export function useTween(target: number, ms = 450) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (reduced()) { setV(target); from.current = target; return; }
    const start = performance.now(), a = from.current, b = target;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms), e = 1 - Math.pow(1 - k, 3);
      setV(a + (b - a) * e);
      if (k < 1) raf = requestAnimationFrame(step); else from.current = b;
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); from.current = b; };
  }, [target, ms]);
  return v;
}

/** Shows the final number at first (so the page is complete without JavaScript), then counts up from 0 when it scrolls into view. */
export function CountUp({ to, suffix = "", prefix = "" }: { to: number; suffix?: string; prefix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [phase, setPhase] = useState<"rest" | "armed" | "go">("rest");
  const v = useTween(phase === "armed" ? 0 : to, 1300);
  useEffect(() => {
    if (reduced() || !("IntersectionObserver" in window)) return;
    setPhase("armed");
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setPhase("go"); io.disconnect(); } }, { threshold: 0.4 });
    if (ref.current) io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return <span ref={ref}>{prefix}{phase === "rest" ? to : Math.round(v)}{suffix}</span>;
}

/** A continuously gliding strip (pauses on hover; still with reduced motion). */
export function Marquee({ items }: { items: string[] }) {
  return (
    <div className="marquee" aria-label={`Works with ${items.join(", ")}`}>
      <div className="marquee-track" aria-hidden="true">
        {[...items, ...items].map((x, i) => <span key={i} className="marquee-item">{x}</span>)}
      </div>
    </div>
  );
}

const NOTES = [
  { dot: "#e0565b", title: "New booking · Airbnb", text: "Harbour Loft · 3 nights · dates blocked everywhere" },
  { dot: "#c9a85c", title: "Clean finished ✓", text: "Camden Flat · video walkthrough uploaded" },
  { dot: "#2f5fb3", title: "Double booking prevented", text: "Booking.com request on taken dates was blocked" },
  { dot: "#6cc485", title: "Fixed with AI help", text: "Guest reset the Wi-Fi router in 2 minutes" },
  { dot: "#f0a640", title: "Restock needed", text: "Coffee pods and toilet rolls running low" },
];

/** An illustrative, animated preview of the product for the hero (sample data, not a real account). */
export function HeroPreview() {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduced()) return;
    const t = setInterval(() => setI((x) => (x + 1) % NOTES.length), 2600);
    return () => clearInterval(t);
  }, []);
  const rows: { name: string; bars: { left: number; width: number; color: string; label: string }[] }[] = [
    { name: "Harbour Loft", bars: [{ left: 4, width: 30, color: "#e0565b", label: "Airbnb" }, { left: 40, width: 40, color: "#2f5fb3", label: "Booking.com" }] },
    { name: "Camden Flat", bars: [{ left: 14, width: 44, color: "#2b6cb0", label: "Vrbo" }, { left: 64, width: 26, color: "#c9a85c", label: "Direct" }] },
    { name: "Sea View", bars: [{ left: 0, width: 22, color: "#2f5fb3", label: "Booking.com" }, { left: 30, width: 34, color: "#e0565b", label: "Airbnb" }] },
  ];
  return (
    <div className="hp" aria-label="Illustration of the TrustiHost calendar with sample bookings">
      <div className="hp-card">
        <div className="hp-head"><b>This week</b><span>Sample listings</span></div>
        <div className="hp-days" aria-hidden="true">{["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => <span key={d}>{d}</span>)}</div>
        {rows.map((r, ri) => (
          <div key={r.name} className="hp-row">
            <span className="hp-name">{r.name}</span>
            <div className="hp-lane">
              {r.bars.map((b, bi) => (
                <span key={bi} className="hp-bar" style={{ left: `${b.left}%`, width: `${b.width}%`, background: b.color, animationDelay: `${300 + ri * 220 + bi * 160}ms` }}>{b.label}</span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="hp-toasts" aria-live="off">
        {NOTES.map((n, k) => (
          <div key={k} className={`hp-toast${k === i ? " on" : ""}`}>
            <span className="hp-dot" style={{ background: n.dot }} />
            <div><b>{n.title}</b><span>{n.text}</span></div>
          </div>
        ))}
      </div>
    </div>
  );
}
