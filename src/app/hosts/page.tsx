"use client";
import Link from "next/link";
import { useState } from "react";
import Header from "@/components/Header";

const FEATURES: [string, string][] = [
  ["A QR code in every property", "Guests scan it and report a problem in under a minute. No app, no sign-up."],
  ["AI that fixes the easy stuff", "The assistant looks at the guest's photos and videos and walks them through safe fixes: tripped switches, Wi-Fi resets, boiler pressure. Fewer call-outs."],
  ["Any language", "Guests write in 27 languages. Replies are translated both ways, so your team always reads English."],
  ["Instant text alerts", "Your team gets a text the moment a guest reports something, with emergencies flagged first."],
  ["A proper job queue", "Assign jobs to technicians, mark them on the way, chat with the guest, and close with \"after\" photos the guest can rate."],
  ["Works with Hostaway", "Connect once and your listings appear automatically, each with its own QR code and printable sign."],
];

export default function Hosts() {
  const [n, setN] = useState(10);
  const monthly = (Math.max(1, n) * 2.5).toFixed(2);
  return (
    <>
      <Header />
      <main className="wrap">
        <div className="col" style={{ maxWidth: 820 }}>
          <section className="hero-band" style={{ padding: "32px 24px", gap: 12 }}>
            <span className="label">For short-let and holiday-let hosts</span>
            <h1 style={{ fontSize: "clamp(1.8rem, 5vw, 2.6rem)" }}>Guest maintenance, sorted.</h1>
            <p style={{ fontSize: "1.08rem", maxWidth: 560 }}>Guests report problems with a photo or video, an AI assistant helps them fix the simple ones, and your team handles the rest from one queue.</p>
            <div className="row" style={{ marginTop: 6 }}>
              <Link className="btn primary" href="/signup">Start 30-day free trial</Link>
              <Link className="btn" href="/staff" style={{ background: "rgb(255 255 255 / .35)", borderColor: "transparent", color: "var(--brand-deep)" }}>Sign in</Link>
            </div>
          </section>

          <section className="features">
            {FEATURES.map(([t, d]) => <div key={t} className="panel" style={{ gap: 6 }}><h3>{t}</h3><p className="muted">{d}</p></div>)}
          </section>

          <section className="panel" id="pricing" style={{ gap: 16 }}>
            <span className="label">Pricing</span>
            <div className="row" style={{ alignItems: "baseline", gap: 8 }}><span style={{ fontFamily: "var(--display)", fontWeight: 900, fontSize: "2.6rem", color: "var(--accent)" }}>£2.50</span><span className="muted">per listing, per month</span></div>
            <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 4 }}>
              <li><b>30 days free.</b> Add a card to start; you&apos;re not charged until the trial ends.</li>
              <li>Add as many listings as you like. You only pay for listings shown to guests.</li>
              <li>Unlimited team members, reports, photos and videos. Text alerts included.</li>
              <li>Cancel any time from your billing page.</li>
            </ul>
            <div className="field" style={{ maxWidth: 320 }}>
              <label htmlFor="calc">How many listings do you have?</label>
              <input id="calc" type="number" min={1} max={5000} value={n} onChange={(e) => setN(Math.max(0, Math.min(5000, Number(e.target.value) || 0)))} />
              <span>That&apos;s <b>£{monthly} a month</b> after your free trial.</span>
            </div>
            <Link className="btn primary big" href="/signup" style={{ maxWidth: 360 }}>Start 30-day free trial</Link>
          </section>
          <p className="muted small" style={{ textAlign: "center" }}>No setup fees. VAT may apply.</p>
        </div>
      </main>
    </>
  );
}
