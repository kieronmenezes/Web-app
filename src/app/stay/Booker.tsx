"use client";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/components/client";

type Day = { day: string; free: boolean; price: number | null; min: number | null };
type Cal = { days: Day[]; currency: string; minStay: number; maxStay: number | null; sleeps: number | null };
type Quote = { nights: number; currency: string; lines: { label: string; amount: number }[]; total: number };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const nice = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const fmt = (n: number, cur: string) => new Intl.NumberFormat("en-GB", { style: "currency", currency: cur || "GBP", maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
const short = (n: number, cur: string) => new Intl.NumberFormat("en-GB", { style: "currency", currency: cur || "GBP", maximumFractionDigits: 0 }).format(n);

/** Pick dates on the calendar, see the price, then book (or ask to book). */
export default function Booker({ site, listing, instant, from, preview }: { site: string; listing: string; instant: boolean; from: string | null; preview: boolean }) {
  const now = new Date();
  const [month, setMonth] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [cal, setCal] = useState<Cal | null>(null);
  const [calErr, setCalErr] = useState("");
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [guests, setGuests] = useState(2);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [qErr, setQErr] = useState("");
  const [step, setStep] = useState<"dates" | "details">("dates");
  const [f, setF] = useState({ name: "", email: "", phone: "", message: "", agree: false, website: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    setCal(null);
    api<Cal>(`/api/site/calendar?site=${site}&listing=${listing}&from=${ymd(month.y, month.m, 1)}`)
      .then((c) => { setCal(c); if (c.sleeps && guests > c.sleeps) setGuests(c.sleeps); }).catch((e) => setCalErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site, listing, month.y, month.m]);

  useEffect(() => {
    setQuote(null); setQErr("");
    if (!start || !end) return;
    api<Quote>("/api/site/quote", { body: { site, listing, checkIn: start, checkOut: end, guests } }).then(setQuote).catch((e) => setQErr(e.message));
  }, [site, listing, start, end, guests]);

  const byDay = useMemo(() => new Map((cal?.days ?? []).map((d) => [d.day, d])), [cal]);
  const today = ymd(now.getFullYear(), now.getMonth(), now.getDate());
  const first = new Date(Date.UTC(month.y, month.m, 1));
  const lead = (first.getUTCDay() + 6) % 7; // weeks start on Monday
  const count = new Date(Date.UTC(month.y, month.m + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, i) => ymd(month.y, month.m, i + 1))];

  function pick(day: string) {
    const d = byDay.get(day);
    if (!start || end || day <= start) {
      if (!d?.free) return;
      setStart(day); setEnd(null); return;
    }
    // Check-out can be on a taken day, as long as every night before it is free.
    for (let t = Date.parse(start + "T00:00:00Z"); t < Date.parse(day + "T00:00:00Z"); t += 86400000) {
      const k = new Date(t).toISOString().slice(0, 10);
      const n = byDay.get(k);
      if (n && !n.free) { if (d?.free) { setStart(day); setEnd(null); } return; }
    }
    setEnd(day);
  }
  const move = (d: number) => setMonth(({ y, m }) => { const t = new Date(Date.UTC(y, m + d, 1)); return { y: t.getUTCFullYear(), m: t.getUTCMonth() }; });
  const canBack = month.y > now.getFullYear() || (month.y === now.getFullYear() && month.m > now.getMonth());
  const max = cal?.sleeps ?? 16;

  async function book(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      const r = await api<{ token: string }>("/api/site/book", { body: { site, listing, checkIn: start, checkOut: end, guests, ...f } });
      window.location.href = `/stay/${site}/booking/${r.token}`;
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  return (
    <div className="st-book">
      <p className="st-book-from">{from ? <><b>{from}</b> a night</> : <b>Check availability</b>}</p>
      {step === "dates" ? (<>
        <div className="st-cal" aria-label="Choose dates">
          <div className="st-cal-head">
            <button type="button" onClick={() => move(-1)} disabled={!canBack} aria-label="Previous month">‹</button>
            <b>{MONTHS[month.m]} {month.y}</b>
            <button type="button" onClick={() => move(1)} aria-label="Next month">›</button>
          </div>
          <div className="st-cal-grid">
            {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((w) => <span key={w} className="st-dow">{w}</span>)}
            {cells.map((day, i) => {
              if (!day) return <span key={`x${i}`} />;
              const d = byDay.get(day);
              const past = day < today;
              const inRange = start && end && day > start && day < end;
              const sel = day === start || day === end;
              const free = !!d?.free && !past;
              const checkoutOk = !!start && !end && day > start;
              return (
                <button type="button" key={day} disabled={!cal || past || (!free && !checkoutOk)} onClick={() => pick(day)}
                  className={`st-day${free ? "" : " off"}${sel ? " sel" : ""}${inRange ? " in" : ""}`} aria-pressed={sel}
                  aria-label={`${nice(day)}${free ? (d?.price ? `, ${short(d.price, cal!.currency)}` : "") : ", not available"}`}>
                  <span>{Number(day.slice(8))}</span>
                  {free && d?.price ? <small>{short(d.price, cal!.currency)}</small> : null}
                </button>
              );
            })}
          </div>
          {!cal && !calErr && <p className="st-muted st-small">Loading dates…</p>}
          {calErr && <p className="st-err">{calErr}</p>}
        </div>
        <div className="st-picked">
          <div><span className="st-small st-muted">Check-in</span><b>{start ? nice(start) : "Choose a date"}</b></div>
          <div><span className="st-small st-muted">Check-out</span><b>{end ? nice(end) : start ? "Choose a date" : "–"}</b></div>
        </div>
        <label className="st-field"><span>Guests</span>
          <select value={guests} onChange={(e) => setGuests(Number(e.target.value))}>{Array.from({ length: max }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} {n === 1 ? "guest" : "guests"}</option>)}</select>
        </label>
        {cal && cal.minStay > 1 && !start && <p className="st-small st-muted">Minimum stay {cal.minStay} nights.</p>}
        {qErr && <p className="st-err">{qErr}</p>}
        {quote && <Lines q={quote} />}
        <button className="st-btn st-wide" disabled={!quote} onClick={() => setStep("details")}>{instant ? "Book now" : "Request to book"}</button>
        {(start || end) && <button className="st-link" onClick={() => { setStart(null); setEnd(null); }}>Clear dates</button>}
      </>) : (
        <form onSubmit={book}>
          <p><b>{nice(start!)} – {nice(end!)}</b><br /><span className="st-muted">{guests} {guests === 1 ? "guest" : "guests"} · <button type="button" className="st-link" onClick={() => setStep("dates")}>Change</button></span></p>
          {quote && <Lines q={quote} />}
          <label className="st-field"><span>Full name</span><input required autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="st-field"><span>Email</span><input required type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
          <label className="st-field"><span>Phone</span><input required type="tel" autoComplete="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
          <label className="st-field"><span>Message to the host (optional)</span><textarea rows={3} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} placeholder="Who's coming, arrival time, anything we should know" /></label>
          <input className="st-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} />
          <label className="st-check"><input type="checkbox" checked={f.agree} onChange={(e) => setF({ ...f, agree: e.target.checked })} /><span>I agree to the house rules and cancellation policy.</span></label>
          {err && <p className="st-err">{err}</p>}
          <button className="st-btn st-wide" disabled={busy || !f.agree || preview}>{busy ? "Sending…" : instant ? "Confirm booking" : "Send booking request"}</button>
          <p className="st-small st-muted">{preview ? "This is a preview, so bookings are switched off." : instant ? "Your dates are reserved straight away. You'll see how to pay on the next page." : "Nothing is charged now. The host replies to confirm, and you'll see how to pay."}</p>
        </form>
      )}
    </div>
  );
}

function Lines({ q }: { q: Quote }) {
  return (
    <dl className="st-lines">
      {q.lines.map((l) => <div key={l.label}><dt>{l.label}</dt><dd>{l.amount < 0 ? "−" : ""}{fmt(Math.abs(l.amount), q.currency)}</dd></div>)}
      <div className="st-total"><dt>Total</dt><dd>{fmt(q.total, q.currency)}</dd></div>
    </dl>
  );
}
