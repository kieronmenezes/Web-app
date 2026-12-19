"use client";
import { use, useCallback, useEffect, useState } from "react";
import { api } from "@/components/client";
import { Icon } from "@/app/onboarding/kit";
import { money, nights, dayLabel } from "@/lib/connect-shared";
import { Host, type HostCard } from "../../parts";

type Data = {
  status: "waiting" | "confirmed" | "closed";
  payment?: { paid: boolean; canPay: boolean; amount_pence: number };
  stay: { first: string; check_in: string; check_out: string; adults: number; children: number; city: string };
  from: string;
  home: { headline: string; location: string; description: string; type: string; bedrooms: number; sleeps: number; amenities: string[]; price_pence: number };
  host: HostCard;
};

function readToken(id: string) {
  const k = `th_stay_${id}`;
  const fromHash = new URLSearchParams(window.location.hash.slice(1)).get("k");
  try { if (fromHash) localStorage.setItem(k, fromHash); return fromHash ?? localStorage.getItem(k); } catch { return fromHash; }
}

export default function GuestStay({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [f, setF] = useState({ name: "", email: "", phone: "", agree: false });
  const [busy, setBusy] = useState(false), [formErr, setFormErr] = useState("");
  const [declining, setDeclining] = useState(false), [reason, setReason] = useState(""), [declined, setDeclined] = useState(false);

  useEffect(() => { setToken(readToken(id)); }, [id]);
  const load = useCallback(async () => {
    if (!token) return;
    try { setD(await api<Data>(`/api/connect/stay/${id}`, { token })); setErr(""); } catch (e) { setErr((e as Error).message); }
  }, [id, token]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (d) document.title = `Your stay in ${d.stay.city}`; }, [d]);

  async function post(body: Record<string, unknown>) {
    setBusy(true); setFormErr("");
    try {
      const r = await api<{ payUrl?: string | null }>(`/api/connect/stay/${id}`, { body: { ...body, back: window.location.href }, token });
      if (r?.payUrl) { window.location.href = r.payUrl; return false; }
      return true;
    } catch (e) { setFormErr((e as Error).message); return false; } finally { setBusy(false); }
  }

  if (token === null) return <Shell><div className="ob-card ob-center"><Icon name="link" size={28} /><h1>This link is incomplete</h1><p className="muted">Open the full link from your message, or ask your host for a new one.</p></div></Shell>;
  if (declined) return <Shell><div className="ob-card ob-center"><Icon name="check" size={28} /><h1>Thanks for letting us know</h1><p className="muted">We&apos;ve told your host. They&apos;ll be in touch about your booking.</p></div></Shell>;
  if (!d) return <Shell>{err ? <div className="ob-card ob-center"><Icon name="warn" size={28} /><h1>We can&apos;t open this</h1><p className="muted">{err}</p></div> : <div className="ob-center"><span className="spin" /></div>}</Shell>;

  const { stay, home } = d, n = nights(stay.check_in, stay.check_out), guests = stay.adults + stay.children;
  const hostName = d.host?.name ?? "your new host";
  return (
    <Shell>
      {d.status === "confirmed" ? (
        <div className="ob-card ob-center hc-done"><span className="ios-icon lg" style={{ background: "#30a46c" }}><Icon name="check" size={30} stroke={3} /></span>
          {d.payment?.canPay ? <>
            <h1>One last step, {stay.first}</h1>
            <p className="muted">{hostName} is holding your stay. Pay £{(d.payment.amount_pence / 100).toFixed(2)} by card to secure it. Your payment goes straight to {hostName}, securely through Stripe.</p>
            {formErr && <p className="callout small">{formErr}</p>}
            <button className="ios-btn ob-big" disabled={busy} onClick={() => post({ action: "pay" })}>{busy && <span className="spin" />}Pay £{(d.payment.amount_pence / 100).toFixed(2)} and secure my stay</button>
          </> : <>
            <h1>You&apos;re booked, {stay.first}</h1><p className="muted">{d.payment?.paid ? `Payment received, thank you. ${hostName} will be in touch with check-in details.` : `${hostName} has your stay in their calendar and will be in touch with check-in details and payment.`} Remember to look out for the cancellation of your original booking from {d.from}.</p>
          </>}</div>
      ) : d.status === "closed" ? (
        <div className="ob-card ob-center"><Icon name="info" size={28} /><h1>This offer has closed</h1><p className="muted">Contact {d.from} about your booking.</p></div>
      ) : (
        <div className="hc-intro"><p className="ob-eyebrow">A new home for your stay</p><h1>Hi {stay.first}, {d.from} found you a place</h1>
          <p className="muted">{d.from} can&apos;t host your stay in {stay.city}, so they&apos;ve found you this home with {hostName}, another trusted host on TrustiHost. Have a look and confirm below.</p></div>
      )}

      <section className="hc-stay">
        <div className="hc-stay-dates">
          <div><small className="muted">Check in</small><b>{dayLabel(stay.check_in, true)}</b></div>
          <Icon name="chev" size={18} />
          <div><small className="muted">Check out</small><b>{dayLabel(stay.check_out, true)}</b></div>
        </div>
        <h2>{home.headline}</h2>
        <div className="hc-facts"><span><Icon name="home" size={14} />{home.type || "Home"}</span><span><Icon name="bed" size={14} />{home.bedrooms} bedroom{home.bedrooms === 1 ? "" : "s"}</span><span><Icon name="users" size={14} />Sleeps {home.sleeps}</span>{home.location && <span><Icon name="search" size={14} />{home.location}</span>}</div>
        {home.description && <p>{home.description}</p>}
        {home.amenities.length > 0 && <div className="hc-needs">{home.amenities.map((a) => <span key={a}>{a}</span>)}</div>}
        <div className="hc-stay-price"><span>{n} night{n === 1 ? "" : "s"} · {guests} guest{guests === 1 ? "" : "s"}</span><b>{money(home.price_pence)}</b></div>
        <div className="hc-from"><small className="muted">Hosted by</small><Host h={d.host} /></div>
      </section>

      {d.status === "waiting" && (declining ? (
        <section className="ob-card hc-confirm">
          <div className="grow"><h2>Not for you?</h2><p className="muted small">We&apos;ll tell {d.from} so they can find you something else.</p>
            <label className="ob-field"><span>Anything they should know? (optional)</span><textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. we need to be closer to the centre" /></label>
            {formErr && <p className="callout small">{formErr}</p>}
            <div className="ob-actions"><button className="ios-btn ghost" onClick={() => setDeclining(false)}>Back</button><button className="ios-btn" disabled={busy} onClick={async () => { if (await post({ action: "decline", reason })) setDeclined(true); }}>Say no to this home</button></div>
          </div>
        </section>
      ) : (
        <section className="ob-card hc-confirm">
          <div className="grow">
            <h2>Confirm your stay</h2>
            <p className="muted small">Your details go only to {hostName}, so they can send your check-in details and take payment.</p>
            <div className="ob-fields">
              <label className="ob-field wide"><span>Full name</span><input type="text" autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
              <label className="ob-field"><span>Email</span><input type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
              <label className="ob-field"><span>Mobile</span><input type="tel" autoComplete="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
            </div>
            <label className="ob-skip"><input type="checkbox" checked={f.agree} onChange={(e) => setF({ ...f, agree: e.target.checked })} /><span><b>Share my details with {hostName}</b><small className="muted">and book this home for {dayLabel(stay.check_in)} to {dayLabel(stay.check_out)}</small></span></label>
            {formErr && <p className="callout small">{formErr}</p>}
            <div className="ob-actions"><button className="ios-btn ghost" onClick={() => setDeclining(true)}>No thanks</button>
              <button className="ios-btn ob-big" disabled={busy || !f.agree || !f.name.trim() || !f.email.trim() || !f.phone.trim()} onClick={async () => { if (await post({ action: "accept", ...f })) load(); }}>{busy && <span className="spin" />}Confirm this home</button></div>
          </div>
        </section>
      ))}
      <p className="muted small hc-foot"><Icon name="shield" size={13} /> Arranged through TrustiHost Host Connect. Keep all messages about this stay with your host.</p>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="ios ob-land">
      <header className="ob-top"><span className="ob-brand">TrustiHost</span><span className="ob-secure"><Icon name="shield" size={14} />Secure booking</span></header>
      <main className="ob-wrap">{children}</main>
    </div>
  );
}
