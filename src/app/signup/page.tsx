"use client";
import Link from "next/link";
import { useState } from "react";
import Header from "@/components/Header";
import PaymentForm, { PayBadges } from "@/components/PaymentForm";
import { api } from "@/components/client";

type Pay = { clientSecret: string; publishableKey: string };

export default function Signup() {
  const [f, setF] = useState({ company: "", name: "", email: "", phone: "", password: "", website: "", terms: false });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [pay, setPay] = useState<Pay | null>(null);
  const [created, setCreated] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function openPayment() {
    setBusy("Loading secure payment…"); setErr("");
    try {
      const r = await api<{ clientSecret?: string; publishableKey?: string; url?: string }>("/api/staff/billing/checkout", { body: { embedded: true } });
      if (r.clientSecret && r.publishableKey) { setPay({ clientSecret: r.clientSecret, publishableKey: r.publishableKey }); setBusy(""); window.scrollTo(0, 0); }
      else if (r.url) window.location.href = r.url; // payment form can't be shown here: use Stripe's page
    } catch (x) { setErr((x as Error).message); setBusy(""); }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setBusy("Creating your account…");
    try { await api("/api/signup", { body: f }); setCreated(true); }
    catch (x) { setErr((x as Error).message); setBusy(""); return; }
    await openPayment();
  }

  const steps = (n: number) => <div className="steps" aria-hidden="true">{[1, 2].map((i) => <span key={i} className={i <= n ? "on" : ""} />)}</div>;

  return (
    <>
      <Header />
      <main className="wrap">
        <div className="col">
          <div className="hero-band">
            <span className="label">30-day free trial · step {pay ? 2 : 1} of 2</span>
            <h1>{pay ? "Add a payment method" : "Create your TrustiHost account"}</h1>
            <p>{pay ? "You won't be charged today. After 30 days it's £2.50 per listing each month, and you can cancel any time." : "£2.50 per listing per month after your trial. Cancel any time."}</p>
          </div>
          {steps(pay ? 2 : 1)}

          {pay ? (
            <section className="panel">
              <div className="row" style={{ justifyContent: "space-between" }}><h3>Pay with</h3><PayBadges /></div>
              <p className="muted small">Apple Pay shows on iPhone, iPad and Mac (Safari), and Google Pay in Chrome and on Android, when you have a card saved there. Otherwise, enter your card details.</p>
              <PaymentForm clientSecret={pay.clientSecret} publishableKey={pay.publishableKey} />
              <p className="muted small">🔒 Payments are processed securely by Stripe. TrustiHost never sees or stores your card details.</p>
            </section>
          ) : (
            <form className="panel" onSubmit={submit}>
              {!created ? (<>
                <div className="field"><label htmlFor="co">Business name</label><input id="co" type="text" autoComplete="organization" value={f.company} onChange={set("company")} placeholder="e.g. Harbour Stays Ltd" /></div>
                <div className="field"><label htmlFor="nm">Your name</label><input id="nm" type="text" autoComplete="name" value={f.name} onChange={set("name")} /></div>
                <div className="field"><label htmlFor="em">Email (you&apos;ll sign in with this)</label><input id="em" type="email" autoComplete="email" value={f.email} onChange={set("email")} /></div>
                <div className="field"><label htmlFor="ph">Mobile for alerts</label><input id="ph" type="tel" autoComplete="tel" value={f.phone} onChange={set("phone")} placeholder="+447700900123" /></div>
                <div className="field"><label htmlFor="pw">Password (10+ characters)</label><input id="pw" type="password" autoComplete="new-password" value={f.password} onChange={set("password")} /></div>
                <input type="text" name="website" value={f.website} onChange={set("website")} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1 }} />
                <label className="check" style={{ alignItems: "flex-start" }}><input type="checkbox" checked={f.terms} onChange={set("terms")} style={{ marginTop: 4 }} />
                  <span>I understand that after the 30-day free trial I&apos;ll be charged £2.50 per listing each month until I cancel.</span></label>
                {err && <p className="callout">{err}</p>}
                <button className="btn primary big" disabled={!!busy || !f.terms}>{busy ? <><span className="spin" /> {busy}</> : "Continue to payment"}</button>
                <div className="row small muted" style={{ gap: 8 }}><span>Next: pay with</span><PayBadges /></div>
              </>) : (<>
                <p>Your account is created.</p>
                {err && <p className="callout">{err}</p>}
                <button type="button" className="btn primary big" disabled={!!busy} onClick={openPayment}>{busy ? <><span className="spin" /> {busy}</> : "Try loading payment again"}</button>
              </>)}
            </form>
          )}
          <p className="muted small" style={{ textAlign: "center" }}>Already have an account? <Link href="/staff">Sign in</Link></p>
        </div>
      </main>
    </>
  );
}
