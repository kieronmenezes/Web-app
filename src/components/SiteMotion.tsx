"use client";
import { useEffect, useRef, useState } from "react";

/** True when the visitor hasn't asked their device to reduce motion. */
function useMotionOk() {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    const set = () => setOk(!m.matches);
    set(); m.addEventListener?.("change", set);
    return () => m.removeEventListener?.("change", set);
  }, []);
  return ok;
}

/** True once the element has scrolled into view (and stays true). */
export function useInView<T extends HTMLElement>(margin = "0px 0px -15% 0px") {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el || seen) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [seen, margin]);
  return [ref, seen] as const;
}

/**
 * Scroll reveals for anything marked data-rv inside the page. Content is visible by default (no JS, search engines,
 * reduced motion); only once this runs does the page opt in by adding .rv-on, and anything already on screen shows at once.
 */
export function useReveal() {
  const ok = useMotionOk();
  useEffect(() => {
    if (!ok) return;
    const root = document.querySelector(".ed"); if (!root) return;
    const els = Array.from(root.querySelectorAll<HTMLElement>("[data-rv]"));
    // Marked with an attribute, not a class: React rewrites the class list when a component re-renders,
    // which used to hide a section again for good.
    const show = (el: Element) => el.setAttribute("data-in", "");
    const pending = () => els.filter((el) => !el.hasAttribute("data-in"));
    /** Anything at or above the bottom of the screen is shown, whether or not the observer has fired yet. */
    const sweep = () => { const vh = window.innerHeight; pending().forEach((el) => { if (el.getBoundingClientRect().top < vh * 0.96) show(el); }); };
    sweep();
    root.classList.add("rv-on");
    let io: IntersectionObserver | null = null;
    if ("IntersectionObserver" in window) {
      io = new IntersectionObserver((list) => list.forEach((e) => {
        if (e.isIntersecting) { show(e.target); io?.unobserve(e.target); }
      }), { rootMargin: "0px 0px -6% 0px", threshold: 0 });
      pending().forEach((el) => io!.observe(el));
    }
    // Safety net: phones can delay the observer during a fast flick, which left blank gaps until a refresh.
    let raf = 0;
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; sweep(); }); };
    const showAll = () => els.forEach(show);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    window.addEventListener("pageshow", sweep);
    document.addEventListener("visibilitychange", sweep);
    // If nothing has been swept after a while (a stalled tab), stop hiding things.
    const idle = window.setTimeout(() => { if (!("IntersectionObserver" in window)) showAll(); }, 1500);
    return () => {
      io?.disconnect(); cancelAnimationFrame(raf); clearTimeout(idle);
      window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll);
      window.removeEventListener("pageshow", sweep); document.removeEventListener("visibilitychange", sweep);
    };
  }, [ok]);
}

/** Small status cards that drift around the hero calendar, showing what happens behind the scenes. */
export function HeroChips() {
  return (
    <div className="hx-chips" aria-hidden="true">
      <div className="hx-chip a"><i className="ok">✓</i><div><b>Dates closed</b><span>Booking.com · Vrbo · Expedia</span></div></div>
      <div className="hx-chip b"><i className="cl">🧹</i><div><b>Clean booked</b><span>Sun 11:00 · Maria</span></div></div>
      <div className="hx-chip c"><i className="mt">🔧</i><div><b>Boiler reported</b><span>Sam is on the way</span></div></div>
    </div>
  );
}

const STEPS = [
  { k: "in", t: "A guest books on Airbnb", d: "The stay lands on your TrustiHost calendar within seconds, with the guest's name, dates and what they paid." },
  { k: "close", t: "Every other site closes those dates", d: "Booking.com, Vrbo and Expedia stop selling the same nights, so nobody else can book them." },
  { k: "clean", t: "The clean books itself", d: "A cleaning job appears for check-out day, with that home's checklist, on your cleaner's phone." },
];

/** "How a booking moves": the visual stays put while the steps scroll past, and it changes to match the step in view. */
export function BookingFlow() {
  const [step, setStep] = useState(0);
  const refs = useRef<(HTMLLIElement | null)[]>([]);
  const ok = useMotionOk();
  const [box, seen] = useInView<HTMLDivElement>("0px 0px -30% 0px");
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 900px)");
    const set = () => setNarrow(m.matches); set(); m.addEventListener?.("change", set);
    return () => m.removeEventListener?.("change", set);
  }, []);
  // Wide screens: the step in the middle of the screen drives the picture.
  useEffect(() => {
    if (narrow) return;
    const io = new IntersectionObserver((list) => list.forEach((e) => {
      if (e.isIntersecting) setStep(Number((e.target as HTMLElement).dataset.i));
    }), { rootMargin: "-45% 0px -45% 0px" });
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, [narrow]);
  // Phones: there's no room for a pinned picture, so it plays the three steps on a loop once in view.
  useEffect(() => {
    if (!narrow) return;
    if (!ok) { setStep(2); return; }
    if (!seen) return;
    setStep(0);
    const t = setInterval(() => setStep((x) => (x + 1) % 3), 2600);
    return () => clearInterval(t);
  }, [narrow, ok, seen]);
  return (
    <div className="bf" ref={box}>
      <div className="bf-stage" aria-hidden="true">
        <div className="bf-panel">
          <div className="bf-head"><b>Harbour Loft</b><span>Brighton · 12–16 Dec</span></div>
          <div className={`bf-card${step >= 0 ? " on" : ""}`}>
            <i style={{ background: "#ff385c" }} />
            <div><b>New booking · J. Moreau</b><span>Airbnb · 4 nights · £612</span></div>
            <em>Confirmed</em>
          </div>
          <ul className="bf-chans">
            {[["Booking.com", "#1a5fd6"], ["Vrbo", "#24356b"], ["Expedia", "#f4bf2a"], ["Plum Guide", "#6062e8"]].map(([n, c], i) => (
              <li key={n} className={step >= 1 ? "on" : ""} style={{ transitionDelay: step >= 1 ? `${i * 140}ms` : "0ms" }}>
                <i style={{ background: c }} /><span>{n}</span><em>{step >= 1 ? "Closed" : "Open"}</em>
              </li>
            ))}
          </ul>
          <div className={`bf-job${step >= 2 ? " on" : ""}`}>
            <div className="bf-job-top"><b>Turnover clean</b><span>Sun 16 Dec · 11:00</span></div>
            <div className="bf-job-who"><i>M</i><span>Maria · 7 checks</span></div>
            <div className="bf-bar"><span /></div>
          </div>
        </div>
      </div>
      <ol className="bf-steps">
        {STEPS.map((s, i) => (
          <li key={s.k} data-i={i} ref={(el) => { refs.current[i] = el; }} className={i === step ? "on" : ""}>
            <span className="bf-n">{i + 1}</span>
            <h3>{s.t}</h3>
            <p>{s.d}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

const CHAT: { who: "g" | "a" | "t"; at: string; text: string }[] = [
  { who: "g", at: "Guest · 21:04", text: "The shower is only running cold." },
  { who: "a", at: "Assistant", text: "Try the hot tap in the kitchen for a minute. Is that hot?" },
  { who: "g", at: "Guest · 21:06", text: "Kitchen is cold too. The boiler shows F28." },
  { who: "t", at: "Your team · 21:07", text: "Thanks Priya. Sam will be there at 8am to look at the boiler." },
];

/** The guest conversation plays message by message, with a typing indicator, once it scrolls into view. */
export function LiveChat() {
  const ok = useMotionOk();
  const [ref, seen] = useInView<HTMLDivElement>();
  const [shown, setShown] = useState(CHAT.length);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!ok || !seen) return;
    let i = 0; let live = true; const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (f: () => void, ms: number) => timers.push(setTimeout(() => live && f(), ms));
    const next = () => {
      if (i >= CHAT.length) { later(() => { i = 0; setShown(0); later(next, 700); }, 6000); return; }
      setTyping(true);
      later(() => { setTyping(false); i += 1; setShown(i); later(next, 900); }, 1100);
    };
    setShown(0); later(next, 400);
    return () => { live = false; timers.forEach(clearTimeout); };
  }, [ok, seen]);
  const nextWho = CHAT[Math.min(shown, CHAT.length - 1)].who;
  return (
    <div className="ed-transcript" ref={ref} aria-label="Sample conversation">
      {CHAT.map((m, i) => (
        <div key={i} className={`${m.who === "t" ? "team" : m.who === "a" ? "ai" : ""}${i < shown ? " in" : " out"}`}>
          <span>{m.at}</span><p>{m.text}</p>
        </div>
      ))}
      {typing && <div className={`typing${nextWho === "t" ? " team" : ""}`} aria-hidden="true"><i /><i /><i /></div>}
    </div>
  );
}

/** Slowly scrolling strip of the sites TrustiHost connects to. Pauses on hover; static with reduced motion. */
/** A site's logo if its file is in public/logos (e.g. airbnb.svg), otherwise its name. Logos show in white to match the page. */
function SiteMark({ name, slug, listItem }: { name: string; slug: string | null; listItem: boolean }) {
  const [failed, setFailed] = useState(!slug);
  return (
    <span role={listItem ? "listitem" : undefined}>
      {failed ? name : <img className="cs-logo" src={`/logos/${slug}.svg`} alt={name} onError={() => setFailed(true)} />}
    </span>
  );
}

export function ChannelStrip() {
  const sites: [string, string | null][] = [["Airbnb", "airbnb"], ["Booking.com", "booking"], ["Vrbo", "vrbo"], ["Expedia", "expedia"], ["Plum Guide", "plumguide"], ["Direct bookings", null], ["Any iCal link", null]];
  return (
    <div className="cs" role="list" aria-label="Connects to">
      <div className="cs-track">
        {[0, 1].map((k) => (
          <div className="cs-set" key={k} aria-hidden={k === 1 ? "true" : undefined}>
            {sites.map(([n, slug]) => <SiteMark key={n} name={n} slug={slug} listItem={k === 0} />)}
          </div>
        ))}
      </div>
    </div>
  );
}
