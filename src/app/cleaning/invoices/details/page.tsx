"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";
import InvoicePaper from "@/components/InvoicePaper";
import { logoDataUrl, pence, pounds, type Profile } from "../lib";

export default function InvoiceDetailsPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="col ios cl inv-wide">{me.cleaning_only ? <Details /> : <p className="callout">This page is for cleaners.</p>}</div></main>}</StaffGate>;
}

const COLOURS = ["#1f5c3a", "#0a84ff", "#5e5ce6", "#bf5af2", "#ff375f", "#ff9f0a", "#0f766e", "#1c1c1e"];

function Details() {
  const [p, setP] = useState<Profile | null>(null);
  const [rate, setRate] = useState("");
  const [err, setErr] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { api<{ profile: Profile }>("/api/cleaning/invoices/profile").then((r) => { setP(r.profile); setRate(r.profile.rate ? pounds(r.profile.rate) : ""); }).catch((e) => setErr(e.message)); }, []);
  if (!p) return err ? <p className="callout">{err}</p> : <p className="muted">Loading…</p>;
  const up = (k: keyof Profile, v: unknown) => { setP({ ...p, [k]: v }); setMsg(""); };

  async function pickLogo(f: File | undefined) {
    if (!f) return;
    try { up("logo", await logoDataUrl(f)); setErr(""); } catch (e) { setErr((e as Error).message); }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const r = pence(rate);
    if (r === null) { setErr("Enter your price per clean as a number, like 45 or 45.50."); return; }
    setBusy(true); setErr("");
    try { const res = await api<{ profile: Profile }>("/api/cleaning/invoices/profile", { method: "PUT", body: { ...p, rate: r } }); setP(res.profile); setMsg("Saved. New invoices use these details."); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  const sample = {
    number: `${p.prefix}${String(p.next_no).padStart(4, "0")}`, status: "draft", issue_date: new Date().toISOString().slice(0, 10), due_date: null, bill_to: "Your host",
    items: [{ d: "Clean: Seaview Cottage, Fri 4 Dec", q: 1, p: pence(rate) || 4500 }, { d: "Laundry", q: 1, p: 1200 }],
    notes: "", currency: p.currency, tax_rate: p.tax_rate, subtotal: (pence(rate) || 4500) + 1200, tax: Math.round(((pence(rate) || 4500) + 1200) * p.tax_rate / 100),
    total: 0, paid_at: null, sender: p,
  };
  sample.total = sample.subtotal + sample.tax;

  return (<>
    <Link className="cl-back" href="/cleaning/invoices">‹ Invoices</Link>
    <div className="cl-head"><div className="grow"><span className="label">Invoices</span><h1>Logo &amp; details</h1>
      <p className="muted">Set these once. Every invoice you send uses them, for every host you clean for.</p></div></div>
    <div className="inv-edit stack">
      <form className="inv-form" onSubmit={save}>
        <section className="ios-card">
          <h3>Your logo</h3>
          <div className="inv-logo-row">
            <button type="button" className="inv-logo-box" onClick={() => file.current?.click()} aria-label={p.logo ? "Change logo" : "Add logo"}>
              {p.logo ? <img src={p.logo} alt="Your logo" /> : <span>+ Add logo</span>}
            </button>
            <div className="grow">
              <p className="muted small">A PNG with a see-through background looks best. Any photo or JPEG works too.</p>
              <div className="cl-actions">
                <button type="button" className="ios-act" onClick={() => file.current?.click()}>{p.logo ? "Change" : "Choose image"}</button>
                {p.logo && <button type="button" className="ios-act" onClick={() => up("logo", null)}>Remove</button>}
              </div>
            </div>
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { pickLogo(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
          <span className="label">Colour</span>
          <div className="inv-colours" role="radiogroup" aria-label="Invoice colour">
            {COLOURS.map((c) => <button key={c} type="button" role="radio" aria-checked={p.colour === c} aria-label={c} className={p.colour === c ? "on" : ""} style={{ background: c }} onClick={() => up("colour", c)} />)}
            <label className="inv-colour-own" title="Pick your own colour"><input type="color" value={p.colour} onChange={(e) => up("colour", e.target.value)} aria-label="Pick your own colour" />Own</label>
          </div>
        </section>

        <section className="ios-card">
          <h3>Your business</h3>
          <label className="field"><span className="label">Business name</span><input value={p.business} onChange={(e) => up("business", e.target.value)} /></label>
          <label className="field"><span className="label">Address</span><textarea rows={3} value={p.address} onChange={(e) => up("address", e.target.value)} /></label>
          <div className="inv-grid">
            <label className="field"><span className="label">Email</span><input type="email" value={p.email} onChange={(e) => up("email", e.target.value)} /></label>
            <label className="field"><span className="label">Phone</span><input type="tel" value={p.phone} onChange={(e) => up("phone", e.target.value)} /></label>
          </div>
        </section>

        <section className="ios-card">
          <h3>Getting paid</h3>
          <label className="field"><span className="label">How to pay you</span><textarea rows={4} value={p.payment} placeholder={"Account name: Shine & Gloss Ltd\nSort code: 00-00-00\nAccount number: 00000000"} onChange={(e) => up("payment", e.target.value)} /></label>
          <div className="inv-grid">
            <label className="field"><span className="label">Usual price per clean</span><input inputMode="decimal" value={rate} placeholder="45.00" onChange={(e) => { setRate(e.target.value); setMsg(""); }} /></label>
            <label className="field"><span className="label">Days to pay</span><input inputMode="numeric" value={p.terms} onChange={(e) => up("terms", e.target.value.replace(/\D/g, ""))} /></label>
            <label className="field"><span className="label">Currency</span><select value={p.currency} onChange={(e) => up("currency", e.target.value)}><option value="GBP">£ Pound</option><option value="EUR">€ Euro</option><option value="USD">$ Dollar</option></select></label>
          </div>
        </section>

        <CardPayments />

        <section className="ios-card">
          <h3>Tax and numbering</h3>
          <div className="inv-grid">
            <label className="field"><span className="label">Tax name</span><input value={p.tax_label} onChange={(e) => up("tax_label", e.target.value)} /></label>
            <label className="field"><span className="label">Tax rate % (0 if not registered)</span><input inputMode="decimal" value={p.tax_rate} onChange={(e) => up("tax_rate", e.target.value)} /></label>
            <label className="field"><span className="label">Tax number (optional)</span><input value={p.tax_no} onChange={(e) => up("tax_no", e.target.value)} /></label>
            <label className="field"><span className="label">Invoice numbers start with</span><input value={p.prefix} onChange={(e) => up("prefix", e.target.value)} /></label>
            <label className="field"><span className="label">Next number</span><input inputMode="numeric" value={p.next_no} onChange={(e) => up("next_no", e.target.value.replace(/\D/g, ""))} /></label>
          </div>
          <label className="field"><span className="label">Message at the bottom</span><input value={p.footer} onChange={(e) => up("footer", e.target.value)} /></label>
        </section>

        {err && <p className="callout" role="alert">{err}</p>}
        {msg && <p className="callout ok" role="status">{msg}</p>}
        <button className="ios-btn cl-big" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </form>
      <div className="inv-preview" aria-label="Preview">
        <span className="label">Preview</span>
        <InvoicePaper inv={sample} />
      </div>
    </div>
  </>);
}

type Card = { available: boolean; connected: boolean; ready: boolean; needsMore: boolean };

/** Lets hosts pay this cleaner's invoices by card. The cleaner connects their own Stripe account, so money goes straight to them. */
function CardPayments() {
  const [c, setC] = useState<Card | null>(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const back = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("card");
  useEffect(() => { api<Card>("/api/cleaning/invoices/card").then(setC).catch((e) => setErr(e.message)); }, []);
  useEffect(() => { if (back) document.getElementById("card")?.scrollIntoView({ block: "center" }); }, [back, c]);
  async function start() {
    setBusy(true); setErr("");
    try { const r = await api<{ url: string }>("/api/cleaning/invoices/card", { method: "POST" }); window.location.assign(r.url); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  if (c && !c.available) return null;
  return (
    <section className="ios-card" id="card">
      <h3>Card payments</h3>
      {!c ? <p className="muted small">{err || "Checking…"}</p> : c.ready ? <>
        <p className="inv-card-on">✓ Hosts can pay your invoices by card</p>
        <p className="muted small">Payments go straight into your own Stripe account and on to your bank. Stripe takes its standard card fee from each payment. TrustiHost takes nothing.</p>
        <a className="ios-act" href="https://dashboard.stripe.com/payments" target="_blank" rel="noreferrer" style={{ alignSelf: "flex-start" }}>Open my Stripe account ↗</a>
      </> : <>
        <p className="muted small">{c.connected
          ? "Stripe needs a few more details before hosts can pay you by card. It usually takes a couple of minutes."
          : "Let hosts pay your invoices by card in one tap. You get your own free Stripe account, and the money goes straight to your bank. Stripe takes its standard card fee from each payment. TrustiHost takes nothing."}</p>
        {back && !c.connected && <p className="muted small">Setup wasn&apos;t finished. You can carry on where you left off.</p>}
        <button type="button" className="ios-btn" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={start}>{busy ? "Opening Stripe…" : c.connected ? "Finish setting up" : "Set up card payments"}</button>
        <p className="muted small">You&apos;ll add your bank details and confirm who you are on Stripe&apos;s secure page, then come straight back here.</p>
      </>}
      {err && c && <p className="callout" role="alert">{err}</p>}
    </section>
  );
}
