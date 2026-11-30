"use client";
import Link from "next/link";
import { useState } from "react";
import Header from "@/components/Header";
import { api } from "@/components/client";

export default function Signup() {
  const [f, setF] = useState({ company: "", name: "", email: "", phone: "", password: "", website: "", terms: false });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setBusy("Creating your account…");
    try {
      await api("/api/signup", { body: f });
    } catch (x) { setErr((x as Error).message); setBusy(""); return; }
    setBusy("Opening secure checkout…");
    try {
      const r = await api<{ url: string }>("/api/staff/billing/checkout", { method: "POST" });
      window.location.href = r.url;
    } catch { window.location.href = "/staff/billing"; }
  }

  return (
    <>
      <Header />
      <main className="wrap">
        <form className="col" onSubmit={submit}>
          <div className="hero-band">
            <span className="label">30-day free trial</span>
            <h1>Create your TrustiHost account</h1>
            <p>£2.50 per listing per month after your trial. Cancel any time.</p>
          </div>
          <section className="panel">
            <div className="field"><label htmlFor="co">Business name</label><input id="co" type="text" autoComplete="organization" value={f.company} onChange={set("company")} placeholder="e.g. Harbour Stays Ltd" /></div>
            <div className="field"><label htmlFor="nm">Your name</label><input id="nm" type="text" autoComplete="name" value={f.name} onChange={set("name")} /></div>
            <div className="field"><label htmlFor="em">Email (you&apos;ll sign in with this)</label><input id="em" type="email" autoComplete="email" value={f.email} onChange={set("email")} /></div>
            <div className="field"><label htmlFor="ph">Mobile for alerts</label><input id="ph" type="tel" autoComplete="tel" value={f.phone} onChange={set("phone")} placeholder="+447700900123" /></div>
            <div className="field"><label htmlFor="pw">Password (10+ characters)</label><input id="pw" type="password" autoComplete="new-password" value={f.password} onChange={set("password")} /></div>
            <input type="text" name="website" value={f.website} onChange={set("website")} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1 }} />
            <label className="check" style={{ alignItems: "flex-start" }}><input type="checkbox" checked={f.terms} onChange={set("terms")} style={{ marginTop: 4 }} />
              <span>I understand that after the 30-day free trial my card will be charged £2.50 per listing each month until I cancel.</span></label>
            {err && <p className="callout">{err}</p>}
            <button className="btn primary big" disabled={!!busy || !f.terms}>{busy ? <><span className="spin" /> {busy}</> : "Continue to add card"}</button>
            <p className="muted small">Next you&apos;ll add a card on Stripe&apos;s secure page. You won&apos;t be charged today.</p>
          </section>
          <p className="muted small" style={{ textAlign: "center" }}>Already have an account? <Link href="/staff">Sign in</Link></p>
        </form>
      </main>
    </>
  );
}
