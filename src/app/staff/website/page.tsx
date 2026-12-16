"use client";
import SafeImg from "@/components/SafeImg";
import { confirmBox } from "@/lib/dialog";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";
import { COLOURS as COLOURS_PUBLIC, STYLES as STYLES_PUBLIC } from "@/lib/booking-site-options";

type Settings = { name: string; headline: string; intro: string; about: string; colour: string; style: string; hero: string; email: string; phone: string; whatsapp: string; instagram: string; slogan: string; slogan_photo: string; privacy: string; terms: string; agreement: string; sign: string; card: string; };
type Site = { handle: string; enabled: boolean; settings: Settings; logo_v: number; has_logo: boolean };
type Listing = { id: string; slug: string; name: string; city: string; title: string; nightly: number | null; currency: string; cover: string | null; instant: boolean; active: boolean; onSite: boolean; summary: string };
type Req = { id: string; property_id: string; ref: string; token: string; status: string; check_in: string; check_out: string; guests: number; name: string; email: string; phone: string; message: string; total: string | null; currency: string | null; created_at: string; details?: { address?: string; city?: string; postcode?: string; country?: string; arrival?: string; reason?: string; others?: string }; signed_at?: string | null; paid?: string; payments?: { at: string; amount: number; how: string }[]; };
type Data = { site: Site; url: string; listings: Listing[]; requests: Req[]; photos: { key: string; url: string; name: string }[] };

export default function WebsitePage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="col ios cl">{me.is_admin ? <Suspense><Website /></Suspense> : <p className="callout">Only admins can manage the booking website.</p>}</div></main>}</StaffGate>;
}

const fmt = (n: number, cur: string | null) => new Intl.NumberFormat("en-GB", { style: "currency", currency: cur || "GBP", maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
const nice = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function Website() {
  const q = useSearchParams(); const router = useRouter();
  const tab = (q.get("tab") ?? "design") as "design" | "listings" | "bookings" | "payments";
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const load = () => api<Data>("/api/staff/website").then(setD).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  async function put(body: unknown, done?: string) {
    setErr(""); setMsg("");
    try { setD(await api<Data>("/api/staff/website", { method: "PUT", body })); if (done) setMsg(done); return true; }
    catch (e) { setErr((e as Error).message); return false; }
  }
  if (!d) return err ? <p className="callout">{err}</p> : <p className="muted">Loading…</p>;
  const on = d.listings.filter((l) => l.onSite).length;
  const waiting = d.requests.filter((r) => r.status === "request" || r.status === "inquiry").length;
  const tabs: [typeof tab, string][] = [["design", "Design"], ["listings", `Listings (${on})`], ["bookings", waiting ? `Bookings (${waiting} new)` : "Bookings"], ["payments", "Payments & agreement"]];
  return (<>
    <div className="cl-head">
      <div className="grow"><span className="label">Direct bookings</span><h1>Booking website</h1>
        <p className="muted">Your own free website where guests book your listings directly, with no booking site fees. Pick your colours, words and photos; we look after the layout, calendar and prices.</p></div>
    </div>

    <div className="ios-card ws-status">
      <label className="pd-switch"><input type="checkbox" role="switch" checked={d.site.enabled} onChange={(e) => put({ enabled: e.target.checked }, e.target.checked ? "Your website is live." : "Your website is switched off.")} /><span aria-hidden="true" /><b>{d.site.enabled ? "Live: guests can book" : "Off: only you can see it"}</b></label>
      <div className="ws-url">
        <code>{d.url}</code>
        <div className="ws-url-btns">
          <a className="ios-btn" href={d.url} target="_blank" rel="noopener">{d.site.enabled ? "Open website" : "Preview"}</a>
          <button className="ios-btn ghost" onClick={() => { navigator.clipboard?.writeText(d.url); setMsg("Link copied."); }}>Copy link</button>
        </div>
      </div>
      {on === 0 && <p className="callout">No listings are on your website yet. Add them under <Link href="/staff/website?tab=listings">Listings</Link>.</p>}
    </div>

    <nav className="ios-seg ws-tabs" aria-label="Website sections">
      {tabs.map(([k, l]) => <button key={k} aria-pressed={tab === k} onClick={() => router.replace(`/staff/website?tab=${k}`)}>{l}</button>)}
    </nav>
    {err && <p className="callout">{err}</p>}
    {msg && <p className="callout ok" role="status">{msg}</p>}

    {tab === "design" && <Design d={d} put={put} reload={load} setMsg={setMsg} setErr={setErr} />}
    {tab === "listings" && <Listings d={d} put={put} />}
    {tab === "bookings" && <Bookings d={d} reload={load} setErr={setErr} />}
    {tab === "payments" && <Payments d={d} put={put} setMsg={setMsg} setErr={setErr} />}
  </>);
}

function Design({ d, put, reload, setMsg, setErr }: { d: Data; put: (b: unknown, done?: string) => Promise<boolean>; reload: () => void; setMsg: (m: string) => void; setErr: (m: string) => void }) {
  const [s, setS] = useState<Settings>(d.site.settings);
  const [handle, setHandle] = useState(d.site.handle);
  const [busy, setBusy] = useState(false);
  const up = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    await put({ settings: s, handle }, "Saved. Open your website to see the changes.");
    setBusy(false);
  }
  async function logo(f: File | undefined) {
    if (!f) return;
    const form = new FormData(); form.append("logo", f);
    try { await api("/api/staff/website/logo", { form }); setMsg("Logo added."); reload(); } catch (e) { setErr((e as Error).message); }
  }
  const brand = COLOURS_PUBLIC.find((c) => c.v === s.colour)?.hex ?? "#362768";
  const base = d.url.slice(0, d.url.lastIndexOf("/") + 1);
  return (<form onSubmit={save} className="ws-form">
    {/* eslint-disable-next-line @next/next/no-page-custom-font */}
    <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?${STYLES_PUBLIC.map((x) => x.font).join("&")}&display=swap`} />
    <section className="ios-card">
      <h2>Name and address</h2>
      <label className="field"><span className="label">Website name</span><input value={s.name} maxLength={60} onChange={(e) => up("name", e.target.value)} placeholder="e.g. Coastal Stays" /></label>
      <label className="field"><span className="label">Web address</span>
        <span className="ws-handle"><span className="muted">{base}</span><input value={handle} maxLength={40} onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} /></span>
        <span className="muted small">Changing this changes your link, so old links stop working.</span></label>
      <div className="field"><span className="label">Logo (optional)</span>
        <div className="ws-logo">
          {d.site.has_logo ? <img src={`/api/site/logo/${d.site.handle}?v=${d.site.logo_v}`} alt="Your logo" /> : <span className="muted small">No logo: your website name is shown instead.</span>}
          <label className="ios-btn ghost">{d.site.has_logo ? "Change" : "Upload logo"}<input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => logo(e.target.files?.[0])} /></label>
          {d.site.has_logo && <button type="button" className="ios-btn ghost" onClick={async () => { await api("/api/staff/website/logo", { method: "DELETE" }); reload(); }}>Remove</button>}
        </div>
        <span className="muted small">PNG with a see-through background looks best. Under 1 MB.</span></div>
    </section>

    <section className="ios-card">
      <h2>Look</h2>
      <div className="field"><span className="label">Colour</span>
        <div className="ws-swatches" role="radiogroup" aria-label="Colour">
          {COLOURS_PUBLIC.map((c) => <button type="button" key={c.v} role="radio" aria-checked={s.colour === c.v} aria-label={c.l} title={c.l} style={{ background: c.hex }} onClick={() => up("colour", c.v)} />)}
        </div></div>
      <div className="field"><span className="label">Style</span>
        <div className="ws-styles" role="radiogroup" aria-label="Style">
          {STYLES_PUBLIC.map((x) => <button type="button" key={x.v} role="radio" aria-checked={s.style === x.v} onClick={() => up("style", x.v)}>
            <b style={{ fontFamily: x.heading, color: brand }}>Aa</b><span>{x.l}</span><small className="muted">{x.d}</small></button>)}
        </div></div>
      <div className="field"><span className="label">Big photo at the top</span>
        {d.photos.length === 0 ? <span className="muted small">Add photos to your listings and they&apos;ll appear here to choose from.</span> : (
          <div className="ws-photos" role="radiogroup" aria-label="Big photo">
            <button type="button" role="radio" aria-checked={!s.hero} onClick={() => up("hero", "")} className="ws-auto">Automatic</button>
            {d.photos.map((p) => <button type="button" key={p.key} role="radio" aria-checked={s.hero === p.key} title={p.name} onClick={() => up("hero", p.key)}><img src={p.url} alt={p.name} loading="lazy" /></button>)}
          </div>)}
      </div>
    </section>

    <section className="ios-card">
      <h2>Words</h2>
      <label className="field"><span className="label">Headline</span><input value={s.headline} maxLength={90} onChange={(e) => up("headline", e.target.value)} placeholder="Book direct for the best price" /></label>
      <label className="field"><span className="label">Introduction</span><textarea rows={2} value={s.intro} maxLength={300} onChange={(e) => up("intro", e.target.value)} /></label>
      <label className="field"><span className="label">About us (optional)</span><textarea rows={5} value={s.about} maxLength={1500} onChange={(e) => up("about", e.target.value)} placeholder="Who you are, how you look after guests, and what makes your homes special." /></label>
    </section>

    <section className="ios-card">
      <h2>Highlight</h2>
      <p className="muted small">A short, bold line with a photo, shown under your homes. For example &quot;Lay in. Switch off.&quot; Leave empty to hide it.</p>
      <label className="field"><span className="label">Slogan</span><input value={s.slogan} maxLength={60} onChange={(e) => up("slogan", e.target.value)} placeholder="Lay in. Switch off." /></label>
      {d.photos.length > 0 && <div className="field"><span className="label">Photo</span>
        <div className="ws-photos" role="radiogroup" aria-label="Highlight photo">
          <button type="button" role="radio" aria-checked={!s.slogan_photo} onClick={() => up("slogan_photo", "")} className="ws-auto">Automatic</button>
          {d.photos.map((p) => <button type="button" key={p.key} role="radio" aria-checked={s.slogan_photo === p.key} title={p.name} onClick={() => up("slogan_photo", p.key)}><img src={p.url} alt={p.name} loading="lazy" /></button>)}
        </div></div>}
    </section>

    <section className="ios-card">
      <h2>Contact details</h2>
      <p className="muted small">Shown at the bottom of every page and on guests&apos; booking pages.</p>
      <div className="inv-grid">
        <label className="field"><span className="label">Email</span><input type="email" value={s.email} onChange={(e) => up("email", e.target.value)} /></label>
        <label className="field"><span className="label">Phone</span><input type="tel" value={s.phone} onChange={(e) => up("phone", e.target.value)} /></label>
        <label className="field"><span className="label">WhatsApp number (optional)</span><input type="tel" value={s.whatsapp} onChange={(e) => up("whatsapp", e.target.value)} placeholder="07700 900123" /></label>
        <label className="field"><span className="label">Instagram (optional)</span><input value={s.instagram} onChange={(e) => up("instagram", e.target.value)} placeholder="yourname" /></label>
      </div>
    </section>
    <section className="ios-card">
      <h2>Privacy policy and terms</h2>
      <p className="muted small">Your website has a simple privacy policy and terms written for you, linked at the bottom of every page. Paste your own here to use them instead.</p>
      <label className="field"><span className="label">Your privacy policy (optional)</span><textarea rows={4} value={s.privacy} maxLength={8000} onChange={(e) => up("privacy", e.target.value)} placeholder="Leave empty to use ours" /></label>
      <label className="field"><span className="label">Your terms and conditions (optional)</span><textarea rows={4} value={s.terms} maxLength={8000} onChange={(e) => up("terms", e.target.value)} placeholder="Leave empty to use ours" /></label>
    </section>
    <div className="ws-save"><button className="ios-btn" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button></div>
  </form>);
}

function Listings({ d, put }: { d: Data; put: (b: unknown, done?: string) => Promise<boolean> }) {
  if (!d.listings.length) return <p className="callout">You don&apos;t have any listings yet. <Link href="/staff/properties">Add one</Link> first.</p>;
  return (<>
    <p className="muted">Switch on the listings guests can book. Each one uses its own photos, description, prices, minimum stay and cancellation policy from its settings. Bookings appear in your calendar and block the dates on your other booking sites.</p>
    <div className="ios-group">
      {d.listings.map((l) => {
        const issue = !l.active ? "Hidden listing: show it to guests first" : l.nightly === null ? "Needs a nightly price" : !l.summary ? "Add a description so guests know what to expect" : null;
        return (
          <div key={l.id} className="ios-cell ws-listing">
            <span className="ws-thumb">{l.cover ? <SafeImg src={l.cover} width={240} fallback={null} /> : null}</span>
            <span className="grow"><b>{l.title}</b>
              <span className="muted small">{[l.city, l.nightly !== null && `${fmt(l.nightly, l.currency)} a night`, l.instant ? "Instant book" : "Guests request to book"].filter(Boolean).join(" · ")}</span>
              {issue && <span className="small ws-issue">{issue} · <Link href={`/staff/properties/${l.id}?s=${l.nightly === null ? "pricing" : "details"}`}>Fix</Link></span>}
              {l.onSite && <span className="small"><a href={`${d.url}/stays/${l.slug}`} target="_blank" rel="noopener">View page</a> · <Link href={`/staff/properties/${l.id}?s=direct`}>Payment details</Link> · <Link href={`/staff/properties/${l.id}?s=availability`}>Instant book &amp; rules</Link></span>}
            </span>
            <label className="pd-switch"><input type="checkbox" role="switch" aria-label={`${l.name} on website`} checked={l.onSite} disabled={!l.active} onChange={(e) => put({ listing: { id: l.id, on: e.target.checked } })} /><span aria-hidden="true" /></label>
          </div>
        );
      })}
    </div>
    <p className="muted small">Guests pay you by bank transfer using the details under each listing&apos;s Direct bookings → Payments. Turn on Instant book (Availability → Instant book) to confirm bookings straight away; otherwise you accept or decline each request.</p>
  </>);
}

function Bookings({ d, reload, setErr }: { d: Data; reload: () => void; setErr: (m: string) => void }) {
  const [busy, setBusy] = useState("");
  const names = new Map(d.listings.map((l) => [l.id, l.name]));
  async function act(id: string, action: string) {
    if (action === "cancel" && !(await confirmBox("Cancel this booking and free up the dates?"))) return;
    setBusy(id); setErr("");
    try { await api(`/api/staff/website/requests/${id}`, { method: "PATCH", body: { action } }); reload(); } catch (e) { setErr((e as Error).message); }
    setBusy("");
  }
  if (!d.requests.length) return <p className="muted">No bookings from your website yet. When guests book or ask to book, they appear here and you get a notification.</p>;
  const label: Record<string, [string, string]> = { request: ["Waiting for you", "sent"], inquiry: ["Question", "sent"], confirmed: ["Confirmed", "paid"], declined: ["Declined", ""], cancelled: ["Cancelled", ""] };
  return (<div className="ios-group">
    {d.requests.map((r) => (
      <div key={r.id} className="ios-cell ws-req">
        <span className="grow">
          <b>{r.name} · {names.get(r.property_id) ?? "Listing"}</b>
          <span className="muted small">{nice(r.check_in)} – {nice(r.check_out)} · {r.guests} {r.guests === 1 ? "guest" : "guests"}{r.total ? ` · ${fmt(Number(r.total), r.currency)}` : ""} · ref {r.ref}</span>
          <span className="small"><a href={`mailto:${r.email}?subject=Your booking ${r.ref}`}>{r.email}</a>{r.phone && <> · <a href={`tel:${r.phone.replace(/[^+0-9]/g, "")}`}>{r.phone}</a></>}</span>
          {r.message && <span className="small ws-msg">“{r.message}”</span>}
          {r.details?.address && <span className="small muted">{[r.details.address, r.details.city, r.details.postcode, r.details.country].filter(Boolean).join(", ")}{r.details.arrival ? ` · arriving ${r.details.arrival}` : ""}{r.details.reason ? ` · ${r.details.reason}` : ""}</span>}
          {r.details?.others && <span className="small muted">Other guests: {r.details.others.replace(/\n+/g, ", ")}</span>}
          {r.status === "confirmed" && r.total && <span className="small">{Number(r.paid ?? 0) >= Number(r.total) ? <b style={{ color: "var(--green)" }}>Paid in full</b> : Number(r.paid ?? 0) > 0 ? <b style={{ color: "var(--amber)" }}>Paid {fmt(Number(r.paid), r.currency)} of {fmt(Number(r.total), r.currency)}</b> : <b style={{ color: "var(--red)" }}>Not paid yet</b>}</span>}
        </span>
        <span className="ws-req-side">
          <span className={`ios-pill inv-pill ${label[r.status]?.[1] ?? ""}`}>{label[r.status]?.[0] ?? r.status}</span>
          {(r.status === "request" || r.status === "inquiry") && <span className="ws-req-btns">
            <button className="ios-btn" disabled={busy === r.id} onClick={() => act(r.id, "accept")}>{r.status === "inquiry" ? "Confirm as booking" : "Accept"}</button>
            <button className="ios-btn ghost" disabled={busy === r.id} onClick={() => act(r.id, "decline")}>Decline</button>
          </span>}
          {r.status === "confirmed" && <button className="ios-btn ghost" disabled={busy === r.id} onClick={() => act(r.id, "cancel")}>Cancel</button>}
          <a className="small" href={`${d.url}/booking/${r.token}`} target="_blank" rel="noopener">Guest&apos;s page</a>
          {r.signed_at && <a className="small" href={`${d.url}/booking/${r.token}/agreement`} target="_blank" rel="noopener">Signed agreement</a>}
          {(r.status === "confirmed" || r.status === "cancelled") && <a className="small" href={`${d.url}/booking/${r.token}/invoice`} target="_blank" rel="noopener">Invoice</a>}
          {r.status === "confirmed" && r.total && Number(r.paid ?? 0) < Number(r.total) && <button className="ios-btn ghost" disabled={busy === r.id} onClick={async () => {
            const left = Number(r.total) - Number(r.paid ?? 0);
            const v = window.prompt(`Record a bank transfer or cash payment from ${r.name}. Amount received:`, left.toFixed(2));
            if (!v) return;
            setBusy(r.id); setErr("");
            try { await api(`/api/staff/website/requests/${r.id}`, { method: "PATCH", body: { action: "record-payment", amount: Number(v.replace(/[^0-9.]/g, "")) } }); reload(); } catch (e) { setErr((e as Error).message); }
            setBusy("");
          }}>Record payment</button>}
        </span>
      </div>
    ))}
  </div>);
}

type PayInfo = { stripe: { available: boolean; connected: boolean; ready: boolean }; standard: string; fields: [string, string][] };

/** Card payments through the host's own Stripe account, and the rental agreement guests sign. */
function Payments({ d, put, setMsg, setErr }: { d: Data; put: (b: unknown, done?: string) => Promise<boolean>; setMsg: (m: string) => void; setErr: (m: string) => void }) {
  const [info, setInfo] = useState<PayInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState(d.site.settings.agreement || "");
  const q = useSearchParams();
  useEffect(() => { api<PayInfo>("/api/staff/website/payments").then((i) => { setInfo(i); if (!d.site.settings.agreement) setText(i.standard); }).catch((e) => setErr(e.message)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (q.get("stripe") === "back") setMsg("Welcome back from Stripe. If anything's still needed, press Continue setting up."); }, [q, setMsg]);
  const connect = async () => { setBusy(true); setErr(""); try { const r = await api<{ url: string }>("/api/staff/website/payments", { body: {} }); window.location.href = r.url; } catch (e) { setErr((e as Error).message); setBusy(false); } };
  const st = info?.stripe, set = d.site.settings;
  return (<>
    <section className="ios-card" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
      <h3 style={{ margin: 0 }}>Card payments</h3>
      <p className="muted small" style={{ margin: 0 }}>Guests pay by card when they book, straight into your own Stripe account. Stripe emails them a receipt and invoice, and your website keeps an invoice on their booking page. The money goes to your bank, and Stripe&apos;s card fee comes out of each payment. TrustiHost never holds your money.</p>
      {!info ? <p className="muted small">Checking Stripe…</p> : !st?.available ? <p className="callout">Card payments aren&apos;t available yet.</p>
        : st.ready ? <>
          <p style={{ margin: 0 }}><b style={{ color: "var(--green)" }}>Stripe connected</b> · ready to take payments</p>
          <label className="pd-switch"><input type="checkbox" role="switch" checked={set.card === "on"} onChange={(e) => put({ settings: { card: e.target.checked ? "on" : "" } }, e.target.checked ? "Guests can now pay by card." : "Card payments switched off. Guests see your bank details instead.")} /><span aria-hidden="true" /><b>Take card payments on my website</b></label>
          <p className="muted small" style={{ margin: 0 }}>With a deposit set in a listing&apos;s Payments settings, guests can pay the deposit now and the rest later, or pay in full.</p>
          <button className="ios-btn ghost" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={connect}>Update Stripe details</button>
        </> : <>
          {st.connected && <p className="callout">Stripe needs a few more details before you can take payments.</p>}
          <button className="ios-btn" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={connect}>{busy ? "Opening Stripe…" : st.connected ? "Continue setting up" : "Connect Stripe"}</button>
          <p className="muted small" style={{ margin: 0 }}>You&apos;ll add your business and bank details on Stripe&apos;s secure page, then come back here.</p>
        </>}
    </section>

    <section className="ios-card" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
      <h3 style={{ margin: 0 }}>Rental agreement</h3>
      <label className="pd-switch"><input type="checkbox" role="switch" checked={set.sign === "on"} onChange={(e) => put({ settings: { sign: e.target.checked ? "on" : "" } }, e.target.checked ? "Guests now sign the rental agreement when they book." : "Guests no longer sign a rental agreement.")} /><span aria-hidden="true" /><b>Guests sign a rental agreement when they book</b></label>
      <p className="muted small" style={{ margin: 0 }}>Guests also give their home address, arrival time, reason for stay and other guests&apos; names. They read the agreement, type their name and draw their signature. You and the guest can view and print the signed copy from the booking.</p>
      <textarea rows={16} value={text} onChange={(e) => setText(e.target.value)} style={{ font: "inherit", fontSize: ".9rem", padding: 12, borderRadius: 12, border: "1px solid var(--line)" }} aria-label="Rental agreement text" />
      {info && <details><summary className="small" style={{ cursor: "pointer" }}>Words filled in for each booking</summary>
        <p className="small muted">{info.fields.map(([k, l]) => <span key={k} style={{ display: "inline-block", marginRight: 12 }}><code>{`{${k}}`}</code> {l}</span>)}</p></details>}
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button className="ios-btn" onClick={() => put({ settings: { agreement: text === info?.standard ? "" : text } }, "Rental agreement saved.")}>Save agreement</button>
        {info && <button className="ios-btn ghost" onClick={() => setText(info.standard)}>Use the standard agreement</button>}
      </div>
      <p className="muted small" style={{ margin: 0 }}>The standard agreement is a general template, not legal advice. Have a solicitor check it if you&apos;re unsure.</p>
    </section>
  </>);
}
