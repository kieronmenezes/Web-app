"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import Header from "@/components/Header";
import { api } from "@/components/client";
import { PORTALS } from "@/lib/portals";
import { ANNUAL_MONTHS_PAID, ANNUAL_SAVING_PCT, PLANS, TRIAL_DAYS, gbp, periodPence, type Interval, type PlanKey } from "@/lib/plans";
import { SOLUTIONS } from "@/lib/solutions";
import { CountUp, HeroPreview, Marquee, useReveal, useTween } from "@/components/Motion";

const portalName = (k: string) => PORTALS.find((p) => p.key === k)!;


export default function Home() {
  const [listings, setListings] = useState(10);
  const [pick, setPick] = useState<PlanKey>("pro");
  const [billing, setBilling] = useState<Interval>("month");
  const SLIDER_MAX = 100;
  const [waitlist, setWaitlist] = useState(false);
  const n = Math.max(1, listings || 1);
  useReveal();

  return (
    <div className="site">
      <Header site />
      <main className="wrap">
        <div className="col" style={{ maxWidth: 1040, gap: 28 }}>
          <section className="lux-hero">
            <div className="hero-grid">
            <div className="hero-copy">
            <span className="lux-eyebrow">The channel manager for short-let hosts</span>
            <h1>All your listings, every booking site, one place.</h1>
            <p>
              TrustiHost keeps your calendars in sync across Airbnb, Booking.com, Vrbo and more, so you never get a double booking, then takes care of what happens between stays: cleaning, maintenance and guest messages.
            </p>
            <div className="row" style={{ gap: 12 }}>
              <a className="btn lux-cta" href="#pricing">See packages and prices</a>
              <a className="btn lux-ghost" href="#demo">Book a free demo</a>
            </div>
            </div>
            <HeroPreview />
            </div>
            <div className="lux-works">
              <span>Works with</span>
              <Marquee items={["Airbnb", "Booking.com", "Vrbo", "Expedia", "Google Calendar", "Hostaway", "iCal"]} />
            </div>
          </section>

          <section className="stats" aria-label="TrustiHost in numbers">
            <div data-reveal="0"><b><CountUp to={15} /></b><span>tools in one platform</span></div>
            <div data-reveal="1"><b><CountUp to={27} /></b><span>guest languages</span></div>
            <div data-reveal="2"><b><CountUp to={30} suffix="-day" /></b><span>free trial</span></div>
            <div data-reveal="3"><b>24/7</b><span>AI help for guests</span></div>
          </section>

          <section id="pricing" className="lux-section" style={{ scrollMarginTop: 80 }}>
            <div className="lux-head" data-reveal="0">
              <span className="lux-kicker">Packages</span>
              <h2>Simple pricing, per listing</h2>
              <p>Every package starts with a {TRIAL_DAYS}-day free trial. Pay monthly with no commitment, or yearly and save {ANNUAL_SAVING_PCT}%.</p>
            </div>
            <div className="calc" data-reveal="1">
              <div className="calc-units">
                <label htmlFor="n-range">How many properties are you managing?</label>
                <div className="calc-row">
                  <input id="n-range" className="range" type="range" min={1} max={SLIDER_MAX} step={1} value={Math.min(n, SLIDER_MAX)}
                    style={{ ["--fill" as string]: `${((Math.min(n, SLIDER_MAX) - 1) / (SLIDER_MAX - 1)) * 100}%` }}
                    aria-valuetext={`${n} listing${n === 1 ? "" : "s"}`} onChange={(e) => setListings(Number(e.target.value))} />
                  <input id="n" className="calc-num" type="number" inputMode="numeric" min={1} max={5000} aria-label="Number of listings" value={listings || ""}
                    onChange={(e) => setListings(Math.max(0, Math.min(5000, Math.floor(Number(e.target.value) || 0))))} />
                </div>
                {n >= SLIDER_MAX && <span className="calc-hint">More than {SLIDER_MAX}? Type the exact number in the box.</span>}
              </div>
              <div className="calc-billing">
                <span id="billing-label" className="calc-label">Billing preference</span>
                <div className="billing-toggle" role="radiogroup" aria-labelledby="billing-label">
                  <button type="button" role="radio" aria-checked={billing === "month"} onClick={() => setBilling("month")}>Monthly</button>
                  <button type="button" role="radio" aria-checked={billing === "year"} onClick={() => setBilling("year")}>Annually</button>
                  <span className="save-badge">Save {ANNUAL_SAVING_PCT}%</span>
                </div>
                <span className="calc-hint">{billing === "month" ? "No commitment. Cancel any time." : `${12 - ANNUAL_MONTHS_PAID} months free, billed once a year.`}</span>
              </div>
            </div>

            {(() => { const cp = PLANS.find((x) => x.key === pick)!; const tot = periodPence(cp.pence, billing) * n; return (
              <div className="calc-total" data-reveal="1" aria-live="polite">
                <div className="calc-total-copy">
                  <span>Your price on <b>{cp.name}</b></span>
                  <small>{n} listing{n === 1 ? "" : "s"} × {gbp(periodPence(cp.pence, billing))} {billing === "year" ? "a year" : "a month"}</small>
                </div>
                <div className="calc-total-amt"><b><Money pence={tot} /></b><small>{billing === "year" ? "a year" : "a month"}</small><Change pence={tot} /></div>
              </div>); })()}

            <div className="plans" role="radiogroup" aria-label="Choose a package">
              {PLANS.map((p, pi) => {
                const chosen = pick === p.key;
                return (
                  <div key={p.key} data-reveal={pi} className={`plan${chosen ? " chosen" : ""}${p.key === "pro" ? " featured" : ""}`} role="radio" aria-checked={chosen} tabIndex={0}
                    onClick={() => setPick(p.key)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPick(p.key); } }}>
                    {p.key === "pro" && <span className="plan-flag">Most popular</span>}
                    <h3>{p.name}</h3>
                    <p className="plan-tag">{p.tagline}</p>
                    <p className="plan-price">
                      {billing === "year" && <s className="plan-was">{gbp(p.pence)}</s>}
                      <b><Money pence={billing === "year" ? Math.round(periodPence(p.pence, "year") / 12) : p.pence} /></b><span> per listing / month</span>
                    </p>
                    <p className="plan-billed">{billing === "year" ? `Billed ${gbp(periodPence(p.pence, "year"))} per listing yearly` : "Billed monthly · no commitment"}</p>
                    <div className="plan-total" aria-live="polite">
                      <span className="plan-total-label">Total for {n} listing{n === 1 ? "" : "s"}</span>
                      <span className="plan-total-amt"><b><Money pence={periodPence(p.pence, billing) * n} /></b><small>{billing === "year" ? "a year" : "a month"}</small></span>
                      <Change pence={periodPence(p.pence, billing) * n} />
                    </div>
                    <ul className="plan-list">
                      {p.portals.map((k) => { const x = portalName(k); return <li key={k}>{x.name}{!x.live && <span className="soon">Coming soon</span>}</li>; })}
                      {p.extras.map((e) => <li key={e}>{e}</li>)}
                    </ul>
                    {p.buyable
                      ? <Link className="btn plan-cta" href={`/signup?plan=${p.key}&listings=${n}&billing=${billing}`} onClick={(e) => e.stopPropagation()}>Start {TRIAL_DAYS}-day free trial</Link>
                      : <button className="btn plan-cta" onClick={(e) => { e.stopPropagation(); setPick(p.key); setWaitlist(true); }}>Join the waitlist</button>}
                    {!p.buyable && <p className="plan-note">Opening soon.</p>}
                  </div>
                );
              })}
            </div>
            {waitlist && <Waitlist listings={n} onClose={() => setWaitlist(false)} />}
            <p className="lux-fine">&quot;Coming soon&quot; tools are included in your package at no extra cost as soon as they&apos;re released. Your price is locked in when you sign up. VAT may apply.</p>
          </section>

          <section id="solutions" className="lux-section" style={{ scrollMarginTop: 80 }}>
            <div className="sol-title" data-reveal="0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo-dark.png" alt="TrustiHost" width={300} height={54} />
              <p>Connect. Manage. Automate. Grow.</p>
            </div>
            <div className="lux-head" data-reveal="0">
              <span className="lux-kicker">Our solutions</span>
              <h2>Everything you need to run short lets</h2>
              <p>One platform for your bookings, guests, team and money. Tools marked &quot;Soon&quot; are included in your package when they&apos;re released.</p>
            </div>
            <div className="sol-grid">
              {SOLUTIONS.map((x, xi) => {
                const inner = (<>
                  <span className={`sol-badge${x.live ? " live" : ""}`}>{x.live ? "Live" : "Soon"}</span>
                  <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{x.icon}</svg>
                  <b>{x.name}</b>
                  <span className="sol-text">{x.text}</span>
                </>);
                return <Link key={x.key} href={`/platform/${x.key}`} className="sol" title={x.text} data-reveal={xi % 5}>{inner}</Link>;
              })}
            </div>
          </section>

          <section id="demo" className="demo" data-reveal="0" style={{ scrollMarginTop: 80 }}>
            <div className="demo-copy">
              <span className="lux-kicker">Free demo</span>
              <h2>See TrustiHost in action</h2>
              <p>Book a free, no-obligation demo with our team. We&apos;ll show you the Channel Manager, Maintenance and Cleaning portals using your own listings, and answer your questions.</p>
              <ul className="demo-list">
                <li>A 30-minute video call at a time that suits you</li>
                <li>Tailored to how many listings you run</li>
                <li>Help moving over from your current tools</li>
              </ul>
            </div>
            <DemoBooking listings={n} />
          </section>

          <section className="lux-band" data-reveal="0">
            <div className="grow" style={{ minWidth: 0 }}>
              <h3>Ready to take the busywork out of hosting?</h3>
              <p>Start your {TRIAL_DAYS}-day free trial today. No charge until it ends.</p>
            </div>
            <div className="row" style={{ gap: 10 }}>
              <a className="btn lux-cta" href="#pricing">Choose a package</a>
              <a className="btn lux-ghost" href="#demo">Book a demo</a>
            </div>
          </section>

          <footer className="lux-foot">
            <span>© {new Date().getFullYear()} TrustiHost</span>
            <Link href="/staff">Sign in</Link>
          </footer>
        </div>
      </main>
    </div>
  );
}

/** A "+£5.00" or "−£5.00" chip that pops up for a moment whenever a total changes. */
function Change({ pence }: { pence: number }) {
  const prev = useRef(pence);
  const [d, setD] = useState<{ v: number; id: number } | null>(null);
  useEffect(() => {
    if (pence === prev.current) return;
    const v = pence - prev.current; prev.current = pence;
    setD((x) => ({ v, id: (x?.id ?? 0) + 1 }));
    const t = setTimeout(() => setD(null), 1600);
    return () => clearTimeout(t);
  }, [pence]);
  if (!d) return null;
  return <span key={d.id} className={`price-change ${d.v > 0 ? "up" : "down"}`} aria-hidden="true">{d.v > 0 ? "+" : "−"}{gbp(Math.abs(d.v))}</span>;
}

/** A price that rolls to its new value when the listing count changes. */
function Money({ pence }: { pence: number }) {
  return <>{gbp(Math.round(useTween(pence)))}</>;
}

/** Shows the owner's Calendly booking calendar when one is set, with the request form as the alternative. */
function DemoBooking({ listings }: { listings: number }) {
  const [url, setUrl] = useState<string | null>(null);
  const [tab, setTab] = useState<"book" | "call">("book");
  const [booked, setBooked] = useState(false);
  useEffect(() => { api<{ calendlyUrl: string }>("/api/site").then((d) => setUrl(d.calendlyUrl || "")).catch(() => setUrl("")); }, []);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin !== "https://calendly.com") return;
      if ((e.data as { event?: string })?.event === "calendly.event_scheduled") setBooked(true);
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, []);
  if (url === null) return <div className="demo-form demo-loading"><span className="spin" /></div>;
  if (!url) return <DemoForm listings={listings} />;
  const src = `${url}?embed_type=Inline&embed_domain=${encodeURIComponent(typeof window === "undefined" ? "" : window.location.hostname)}&hide_gdpr_banner=1&primary_color=0b2a17`;
  return (
    <div className="demo-book">
      <div className="billing-toggle demo-tabs" role="tablist" aria-label="How to book">
        <button type="button" role="tab" aria-selected={tab === "book"} onClick={() => setTab("book")}>Pick a time</button>
        <button type="button" role="tab" aria-selected={tab === "call"} onClick={() => setTab("call")}>Ask us to call you</button>
      </div>
      {tab === "book" ? (<>
        {booked && <p className="callout ok" role="status">You&apos;re booked in! Check your email for the invite and joining link.</p>}
        <iframe className="demo-cal" src={src} title="Choose a time for your TrustiHost demo" loading="lazy" />
        <p className="lux-fine">Times are shown in your own time zone. You&apos;ll get a calendar invite by email straight away.</p>
      </>) : <DemoForm listings={listings} />}
    </div>
  );
}

function DemoForm({ listings }: { listings: number }) {
  const [f, setF] = useState({ name: "", email: "", phone: "", company: "", bestTime: "Any time", message: "", website: "" });
  const [count, setCount] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  if (done) return (
    <div className="demo-form demo-done" role="status">
      <span className="demo-tick" aria-hidden="true">✓</span>
      <h3>Thanks, {f.name.split(" ")[0]}!</h3>
      <p>We&apos;ve got your request and will be in touch within one working day to arrange your demo.</p>
    </div>
  );
  return (
    <form className="demo-form" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try { await api("/api/demo", { body: { ...f, listings: count ?? listings } }); setDone(true); }
      catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <div className="demo-grid">
        <div className="field"><label htmlFor="dm-n">Your name</label><input id="dm-n" type="text" autoComplete="name" required value={f.name} onChange={set("name")} /></div>
        <div className="field"><label htmlFor="dm-c">Business name <span className="muted">(optional)</span></label><input id="dm-c" type="text" autoComplete="organization" value={f.company} onChange={set("company")} /></div>
        <div className="field"><label htmlFor="dm-e">Email</label><input id="dm-e" type="email" autoComplete="email" required value={f.email} onChange={set("email")} /></div>
        <div className="field"><label htmlFor="dm-p">Phone <span className="muted">(optional)</span></label><input id="dm-p" type="tel" autoComplete="tel" value={f.phone} onChange={set("phone")} /></div>
        <div className="field"><label htmlFor="dm-l">Number of listings</label><input id="dm-l" type="number" inputMode="numeric" min={1} max={99999} value={count ?? listings} onChange={(e) => setCount(Math.max(1, Math.floor(Number(e.target.value) || 1)))} /></div>
        <div className="field"><label htmlFor="dm-t">Best time to call</label>
          <select id="dm-t" value={f.bestTime} onChange={set("bestTime")}>{["Any time", "Morning", "Afternoon", "Evening"].map((t) => <option key={t}>{t}</option>)}</select></div>
      </div>
      <div className="field"><label htmlFor="dm-m">Anything you&apos;d like us to cover? <span className="muted">(optional)</span></label><textarea id="dm-m" rows={3} value={f.message} onChange={set("message")} /></div>
      <input type="text" name="website" value={f.website} onChange={set("website")} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1 }} />
      {err && <p className="callout">{err}</p>}
      <button className="btn lux-cta big" disabled={busy}>{busy ? <><span className="spin" /> Sending…</> : "Book my free demo"}</button>
      <p className="lux-fine">No obligation. We&apos;ll only use your details to arrange your demo.</p>
    </form>
  );
}

function Waitlist({ listings, onClose }: { listings: number; onClose: () => void }) {
  const [f, setF] = useState({ name: "", email: "", company: "", website: "" });
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (done) return <p className="callout ok">You&apos;re on the Starter waitlist. We&apos;ll email you as soon as it opens.</p>;
  return (
    <form className="panel" style={{ background: "var(--bg)" }} onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try { await api("/api/waitlist", { body: { ...f, plan: "starter", listings } }); setDone(true); }
      catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <h3>Join the Starter waitlist</h3>
      <p className="muted small">Starter opens when our Channel Manager launches. Leave your details and we&apos;ll let you know.</p>
      <div className="row">
        <div className="field grow"><label htmlFor="wl-n">Your name</label><input id="wl-n" type="text" autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="field grow"><label htmlFor="wl-e">Email</label><input id="wl-e" type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
      </div>
      <div className="field"><label htmlFor="wl-c">Business name <span className="muted">(optional)</span></label><input id="wl-c" type="text" autoComplete="organization" value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></div>
      <input type="text" name="website" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1 }} />
      {err && <p className="callout">{err}</p>}
      <div className="row"><button className="btn primary" disabled={busy}>{busy ? "Joining…" : "Join the waitlist"}</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
    </form>
  );
}
