"use client";
import Link from "next/link";
import { useState } from "react";
import Header from "@/components/Header";
import { api } from "@/components/client";
import { PORTALS } from "@/lib/portals";
import { PLANS, TRIAL_DAYS, gbp, type PlanKey } from "@/lib/plans";

const portalName = (k: string) => PORTALS.find((p) => p.key === k)!;

export default function Home() {
  const [listings, setListings] = useState(10);
  const [pick, setPick] = useState<PlanKey>("pro");
  const [waitlist, setWaitlist] = useState(false);
  const n = Math.max(1, listings || 1);

  return (
    <>
      <Header site />
      <main className="wrap">
        <div className="col" style={{ maxWidth: 980 }}>
          <section className="hero-band" style={{ padding: "40px 28px", gap: 14 }}>
            <span className="label">The channel manager for short-let hosts</span>
            <h1 style={{ fontSize: "clamp(2rem, 6vw, 3.1rem)", lineHeight: 1.05 }}>All your listings, every booking site, one place.</h1>
            <p style={{ fontSize: "1.1rem", maxWidth: 640 }}>
              TrustiHost keeps your calendars in sync across Airbnb, Booking.com, Vrbo and more, so you never get a double booking, then takes care of what happens between bookings: cleaning, maintenance and guest messages.
            </p>
            <div className="row" style={{ marginTop: 4 }}>
              <a className="btn primary" href="#pricing">See packages and prices</a>
              <Link className="btn" href="/staff" style={{ background: "rgb(255 255 255 / .35)", borderColor: "transparent", color: "var(--brand-deep)" }}>Sign in</Link>
            </div>
          </section>

          <section id="solutions" className="field" style={{ gap: 12, scrollMarginTop: 80 }}>
            <div className="field" style={{ gap: 2 }}><span className="label">Our solutions</span><h2>Four tools that work together</h2></div>
            <div className="portal-cards">
              {["channels", "maintenance", "cleaning", "connect"].map((k) => {
                const p = portalName(k);
                return (
                  <div key={k} className="portal-card">
                    <span className="row" style={{ justifyContent: "space-between" }}><b>{p.name}</b><span className={`pill ${p.live ? "s-fixed" : "s-escalated"}`}>{p.live ? "Available now" : "Coming soon"}</span></span>
                    <span className="muted small">{p.blurb}</span>
                    {!p.live && <Link className="small" href={p.href} style={{ fontWeight: 700 }}>What it will do →</Link>}
                  </div>
                );
              })}
            </div>
          </section>

          <section id="pricing" className="panel" style={{ gap: 18, scrollMarginTop: 80 }}>
            <div className="field" style={{ gap: 2 }}><span className="label">Packages</span><h2>Simple pricing per listing</h2></div>
            <div className="row" style={{ alignItems: "flex-end", gap: 14 }}>
              <div className="field" style={{ maxWidth: 260 }}>
                <label htmlFor="n">How many listings do you have?</label>
                <input id="n" type="number" inputMode="numeric" min={1} max={5000} value={listings || ""} onChange={(e) => setListings(Math.max(0, Math.min(5000, Math.floor(Number(e.target.value) || 0))))} />
              </div>
              <p className="muted small" style={{ flex: "1 1 240px" }}>Prices are per listing shown to guests, per month. Every package starts with a {TRIAL_DAYS}-day free trial. Cancel any time.</p>
            </div>

            <div className="plans" role="radiogroup" aria-label="Choose a package">
              {PLANS.map((p) => {
                const total = p.pence * n;
                const chosen = pick === p.key;
                return (
                  <div key={p.key} className={`plan${chosen ? " chosen" : ""}${p.key === "pro" ? " popular" : ""}`} role="radio" aria-checked={chosen} tabIndex={0}
                    onClick={() => setPick(p.key)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPick(p.key); } }}>
                    {p.key === "pro" && <span className="plan-flag">Most popular</span>}
                    <h3>{p.name}</h3>
                    <p className="muted small">{p.tagline}</p>
                    <p className="plan-price"><b>{gbp(p.pence)}</b><span className="muted"> per listing / month</span></p>
                    <p className="plan-total">{n} listing{n === 1 ? "" : "s"} = <b>{gbp(total)}</b> a month</p>
                    <ul className="plan-list">
                      {p.portals.map((k) => { const x = portalName(k); return <li key={k}>{x.name}{!x.live && <span className="soon">Coming soon</span>}</li>; })}
                      {p.extras.map((e) => <li key={e}>{e}</li>)}
                    </ul>
                    {p.buyable
                      ? <Link className={`btn ${chosen ? "primary" : ""}`} href={`/signup?plan=${p.key}&listings=${n}`} onClick={(e) => e.stopPropagation()}>Start {TRIAL_DAYS}-day free trial</Link>
                      : <button className="btn" onClick={(e) => { e.stopPropagation(); setPick(p.key); setWaitlist(true); }}>Join the waitlist</button>}
                    {!p.buyable && <p className="muted small" style={{ margin: 0 }}>Opens when Channel Manager launches.</p>}
                  </div>
                );
              })}
            </div>
            {waitlist && <Waitlist listings={n} onClose={() => setWaitlist(false)} />}
            <p className="muted small">&quot;Coming soon&quot; tools are included in your package at no extra cost as soon as they&apos;re released. Your price is locked in when you sign up. VAT may apply.</p>
          </section>

          <section className="panel" style={{ gap: 8 }}>
            <h3>Staying at one of our hosts&apos; properties?</h3>
            <p className="muted">Scan the QR code in the property to report a problem, or <Link href="/report">find your property here</Link>.</p>
          </section>
        </div>
      </main>
    </>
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
