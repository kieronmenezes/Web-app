"use client";
import Link from "next/link";
import { useState } from "react";
import Header from "@/components/Header";
import { api } from "@/components/client";
import { PORTALS } from "@/lib/portals";
import { PLANS, TRIAL_DAYS, gbp, type PlanKey } from "@/lib/plans";

const portalName = (k: string) => PORTALS.find((p) => p.key === k)!;

const ICONS: Record<string, React.ReactNode> = {
  channels: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  maintenance: <path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z" />,
  cleaning: <><path d="M9 3h6l-1 6h-4z" /><path d="M7 9h10l1 12H6z" /></>,
  connect: <><path d="M4 5h16v10H8l-4 4z" /><path d="M8 9h8M8 12h5" /></>,
};

export default function Home() {
  const [listings, setListings] = useState(10);
  const [pick, setPick] = useState<PlanKey>("pro");
  const [waitlist, setWaitlist] = useState(false);
  const n = Math.max(1, listings || 1);

  return (
    <div className="site">
      <Header site />
      <main className="wrap">
        <div className="col" style={{ maxWidth: 1040, gap: 28 }}>
          <section className="lux-hero">
            <span className="lux-eyebrow">The channel manager for short-let hosts</span>
            <h1>All your listings, every booking site, one place.</h1>
            <p>
              TrustiHost keeps your calendars in sync across Airbnb, Booking.com, Vrbo and more, so you never get a double booking, then takes care of what happens between stays: cleaning, maintenance and guest messages.
            </p>
            <div className="row" style={{ gap: 12 }}>
              <a className="btn lux-cta" href="#pricing">See packages and prices</a>
              <Link className="btn lux-ghost" href="/staff">Sign in</Link>
            </div>
            <div className="lux-works">
              <span>Works with</span>
              {["Airbnb", "Booking.com", "Vrbo", "Expedia", "Google Calendar", "Hostaway"].map((x) => <b key={x}>{x}</b>)}
            </div>
          </section>

          <section id="pricing" className="lux-section" style={{ scrollMarginTop: 80 }}>
            <div className="lux-head">
              <span className="lux-kicker">Packages</span>
              <h2>Simple pricing, per listing</h2>
              <p>Every package starts with a {TRIAL_DAYS}-day free trial. Pay by card or Apple Pay, cancel any time.</p>
            </div>
            <div className="lux-calc">
              <label htmlFor="n">How many listings do you have?</label>
              <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
                <button type="button" className="btn small" aria-label="One fewer listing" onClick={() => setListings(Math.max(1, n - 1))}>−</button>
                <input id="n" type="number" inputMode="numeric" min={1} max={5000} value={listings || ""} onChange={(e) => setListings(Math.max(0, Math.min(5000, Math.floor(Number(e.target.value) || 0))))} />
                <button type="button" className="btn small" aria-label="One more listing" onClick={() => setListings(Math.min(5000, n + 1))}>+</button>
              </div>
            </div>

            <div className="plans" role="radiogroup" aria-label="Choose a package">
              {PLANS.map((p) => {
                const total = p.pence * n;
                const chosen = pick === p.key;
                return (
                  <div key={p.key} className={`plan${chosen ? " chosen" : ""}${p.key === "pro" ? " featured" : ""}`} role="radio" aria-checked={chosen} tabIndex={0}
                    onClick={() => setPick(p.key)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPick(p.key); } }}>
                    {p.key === "pro" && <span className="plan-flag">Most popular</span>}
                    <h3>{p.name}</h3>
                    <p className="plan-tag">{p.tagline}</p>
                    <p className="plan-price"><b>{gbp(p.pence)}</b><span> per listing / month</span></p>
                    <p className="plan-total">{n} listing{n === 1 ? "" : "s"} · <b>{gbp(total)}</b> a month</p>
                    <ul className="plan-list">
                      {p.portals.map((k) => { const x = portalName(k); return <li key={k}>{x.name}{!x.live && <span className="soon">Coming soon</span>}</li>; })}
                      {p.extras.map((e) => <li key={e}>{e}</li>)}
                    </ul>
                    {p.buyable
                      ? <Link className="btn plan-cta" href={`/signup?plan=${p.key}&listings=${n}`} onClick={(e) => e.stopPropagation()}>Start {TRIAL_DAYS}-day free trial</Link>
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
            <div className="lux-head">
              <span className="lux-kicker">Our solutions</span>
              <h2>Four tools that work together</h2>
              <p>A booking lands in the Channel Manager, the clean is scheduled, and anything the guest reports goes straight to your maintenance team.</p>
            </div>
            <div className="lux-tools">
              {["channels", "maintenance", "cleaning", "connect"].map((k) => {
                const p = portalName(k);
                return (
                  <div key={k} className="lux-tool">
                    <span className="lux-icon"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{ICONS[k]}</svg></span>
                    <span className="row" style={{ justifyContent: "space-between", gap: 8 }}><b>{p.name}</b><span className={`lux-badge${p.live ? " live" : ""}`}>{p.live ? "Available now" : "Coming soon"}</span></span>
                    <span className="lux-tool-text">{p.blurb}</span>
                    {!p.live && <Link className="small" href={p.href} style={{ fontWeight: 700 }}>What it will do →</Link>}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="lux-band">
            <div className="grow" style={{ minWidth: 0 }}>
              <h3>Ready to take the busywork out of hosting?</h3>
              <p>Start your {TRIAL_DAYS}-day free trial today. No charge until it ends.</p>
            </div>
            <a className="btn lux-cta" href="#pricing">Choose a package</a>
          </section>

          <footer className="lux-foot">
            <span>© {new Date().getFullYear()} TrustiHost</span>
            <Link href="/report">Staying with one of our hosts? Report a problem</Link>
            <Link href="/staff">Sign in</Link>
          </footer>
        </div>
      </main>
    </div>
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
