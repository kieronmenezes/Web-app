"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/components/client";

/**
 * Booking on a listing page. One shared state (dates, guests, price) used by the "Available days" calendar in the page,
 * the booking card (beside the page on wide screens, a pop-up from the bottom bar on phones and tablets).
 */

type Day = { day: string; free: boolean; price: number | null; min: number | null };
type Cal = { days: Day[]; currency: string; minStay: number; maxStay: number | null; sleeps: number | null };
type Quote = { nights: number; currency: string; lines: { label: string; amount: number }[]; total: number };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const DAY = 86400000;
const nice = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const fmt = (n: number, cur: string) => new Intl.NumberFormat("en-GB", { style: "currency", currency: cur || "GBP", maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
const short = (n: number, cur: string) => new Intl.NumberFormat("en-GB", { style: "currency", currency: cur || "GBP", maximumFractionDigits: 0 }).format(n);

type Ctx = {
  site: string; listing: string; instant: boolean; preview: boolean; from: string | null;
  days: Map<string, Day>; cal: Cal | null; load: (y: number, m: number) => void;
  start: string | null; end: string | null; pick: (day: string) => void; clear: () => void;
  guests: number; setGuests: (n: number) => void; quote: Quote | null; qErr: string;
  open: boolean; setOpen: (v: boolean) => void;
};
const BookCtx = createContext<Ctx | null>(null);
const useBook = () => useContext(BookCtx)!;

export function BookingProvider({ site, listing, instant, preview, from, initial, children }: {
  site: string; listing: string; instant: boolean; preview: boolean; from: string | null;
  initial?: { checkIn?: string; checkOut?: string; guests?: number }; children: React.ReactNode;
}) {
  const [days, setDays] = useState(new Map<string, Day>());
  const [cal, setCal] = useState<Cal | null>(null);
  const loaded = useRef(new Set<string>());
  const [start, setStart] = useState<string | null>(initial?.checkIn ?? null);
  const [end, setEnd] = useState<string | null>(initial?.checkOut ?? null);
  const [guests, setGuests] = useState(initial?.guests && initial.guests > 0 ? initial.guests : 2);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [qErr, setQErr] = useState("");
  const [open, setOpen] = useState(false);

  const load = useCallback((y: number, m: number) => {
    const key = ymd(y, m, 1);
    if (loaded.current.has(key)) return;
    loaded.current.add(key);
    api<Cal>(`/api/site/calendar?site=${site}&listing=${listing}&from=${key}`).then((c) => {
      setCal((old) => old ?? c);
      setDays((old) => { const n = new Map(old); for (const d of c.days) n.set(d.day, d); return n; });
    }).catch(() => loaded.current.delete(key));
  }, [site, listing]);

  useEffect(() => { if (cal?.sleeps && guests > cal.sleeps) setGuests(cal.sleeps); }, [cal, guests]);
  useEffect(() => {
    setQuote(null); setQErr("");
    if (!start || !end) return;
    api<Quote>("/api/site/quote", { body: { site, listing, checkIn: start, checkOut: end, guests } }).then(setQuote).catch((e) => setQErr(e.message));
  }, [site, listing, start, end, guests]);

  const pick = useCallback((day: string) => {
    const d = days.get(day);
    if (!start || end || day <= start) { if (d?.free) { setStart(day); setEnd(null); } return; }
    // Check-out can fall on a taken day, as long as every night before it is free.
    for (let t = Date.parse(start + "T00:00:00Z"); t < Date.parse(day + "T00:00:00Z"); t += DAY) {
      const n = days.get(new Date(t).toISOString().slice(0, 10));
      if (n && !n.free) { if (d?.free) { setStart(day); setEnd(null); } return; }
    }
    setEnd(day);
  }, [days, start, end]);

  const value: Ctx = { site, listing, instant, preview, from, days, cal, load, start, end, pick, clear: () => { setStart(null); setEnd(null); }, guests, setGuests, quote, qErr, open, setOpen };
  return <BookCtx.Provider value={value}>{children}</BookCtx.Provider>;
}

/** A month (or two, side by side on wide screens) of dates: free nights with their price, taken nights crossed out. */
export function DateGrid({ months = 1 }: { months?: 1 | 2 }) {
  const b = useBook();
  const now = new Date();
  const today = ymd(now.getFullYear(), now.getMonth(), now.getDate());
  const [first, setFirst] = useState(() => {
    const s = b.start ? new Date(b.start + "T12:00:00Z") : now;
    return { y: s.getUTCFullYear(), m: s.getUTCMonth() };
  });
  const shown = Array.from({ length: months }, (_, i) => { const t = new Date(Date.UTC(first.y, first.m + i, 1)); return { y: t.getUTCFullYear(), m: t.getUTCMonth() }; });
  useEffect(() => { for (const x of shown) b.load(x.y, x.m); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [first.y, first.m, months]);
  const move = (d: number) => setFirst(({ y, m }) => { const t = new Date(Date.UTC(y, m + d, 1)); return { y: t.getUTCFullYear(), m: t.getUTCMonth() }; });
  const canBack = first.y > now.getFullYear() || (first.y === now.getFullYear() && first.m > now.getMonth());
  const cur = b.cal?.currency ?? "GBP";
  return (
    <div className={`st-cal m${months}`}>
      <div className="st-cal-nav">
        <button type="button" onClick={() => move(-1)} disabled={!canBack} aria-label="Previous month">‹</button>
        <button type="button" onClick={() => move(1)} aria-label="Next month">›</button>
      </div>
      {shown.map(({ y, m }) => {
        const lead = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7;
        const count = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
        const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, i) => ymd(y, m, i + 1))];
        return (
          <div key={`${y}-${m}`} className="st-month">
            <b className="st-month-name">{MONTHS[m]} {y}</b>
            <div className="st-cal-grid">
              {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((w) => <span key={w} className="st-dow">{w}</span>)}
              {cells.map((day, i) => {
                if (!day) return <span key={`x${i}`} />;
                const d = b.days.get(day);
                const past = day < today;
                const free = !!d?.free && !past;
                const sel = day === b.start || day === b.end;
                const inRange = b.start && b.end && day > b.start && day < b.end;
                const checkoutOk = !!b.start && !b.end && day > b.start;
                return (
                  <button type="button" key={day} disabled={!d || past || (!free && !checkoutOk)} onClick={() => b.pick(day)}
                    className={`st-day${free ? "" : " off"}${sel ? " sel" : ""}${inRange ? " in" : ""}`} aria-pressed={sel}
                    aria-label={`${nice(day)}${free ? (d?.price ? `, ${short(d.price, cur)}` : "") : ", not available"}`}>
                    <span>{Number(day.slice(8))}</span>
                    {free && d?.price ? <small>{short(d.price, cur)}</small> : null}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      <p className="st-small st-muted st-cal-hint">{!b.start ? "Choose your check-in date" : !b.end ? "Now choose your check-out date" : `${nice(b.start)} – ${nice(b.end)}`}</p>
    </div>
  );
}

/** The "Available days" section in the page. */
export function AvailableDays() {
  const b = useBook();
  return (<>
    <DateGrid months={2} />
    {(b.start || b.end) && <div className="st-row-btns">
      <button type="button" className="st-btn ghost" onClick={b.clear}>Clear dates</button>
      {b.end && <button type="button" className="st-btn" onClick={() => b.setOpen(true)}>See price</button>}
    </div>}
  </>);
}

/** The booking card: dates, guests, price, then the guest's details. */
function Card() {
  const b = useBook();
  const [step, setStep] = useState<"dates" | "details">("dates");
  const [kind, setKind] = useState<"book" | "inquiry">("book");
  const [pickDates, setPickDates] = useState(false);
  const [f, setF] = useState({ name: "", email: "", phone: "", message: "", agree: false, website: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const max = b.cal?.sleeps ?? 16;
  const go = (k: "book" | "inquiry") => { setKind(k); setStep("details"); setErr(""); };

  async function send(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      const r = await api<{ token: string }>("/api/site/book", { body: { site: b.site, listing: b.listing, checkIn: b.start, checkOut: b.end, guests: b.guests, kind, ...f } });
      window.location.href = `/stay/${b.site}/booking/${r.token}`;
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  if (step === "details") return (
    <form onSubmit={send} className="st-card-form">
      <button type="button" className="st-link st-back-step" onClick={() => setStep("dates")}>‹ Back</button>
      <h3>{kind === "inquiry" ? "Send an inquiry" : b.instant ? "Book your stay" : "Request to book"}</h3>
      <p className="st-muted st-small">{nice(b.start!)} – {nice(b.end!)} · {b.guests} {b.guests === 1 ? "guest" : "guests"}{b.quote ? ` · ${fmt(b.quote.total, b.quote.currency)}` : ""}</p>
      <label className="st-field"><span>Full name</span><input required autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <label className="st-field"><span>Email</span><input required type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
      <label className="st-field"><span>Phone</span><input required type="tel" autoComplete="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
      <label className="st-field"><span>{kind === "inquiry" ? "Your question" : "Message to the host (optional)"}</span><textarea rows={3} required={kind === "inquiry"} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} placeholder={kind === "inquiry" ? "Ask anything about the home or your stay" : "Who's coming, arrival time, anything we should know"} /></label>
      <input className="st-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} />
      {kind === "book" && <label className="st-check"><input type="checkbox" checked={f.agree} onChange={(e) => setF({ ...f, agree: e.target.checked })} /><span>I agree to the house rules and cancellation policy.</span></label>}
      {err && <p className="st-err">{err}</p>}
      <button className="st-btn st-wide" disabled={busy || (kind === "book" && !f.agree) || b.preview}>{busy ? "Sending…" : kind === "inquiry" ? "Send inquiry" : b.instant ? "Confirm booking" : "Send booking request"}</button>
      <p className="st-small st-muted">{b.preview ? "This is a preview, so bookings are switched off." : kind === "inquiry" ? "The host will reply by email or phone. Nothing is booked yet." : b.instant ? "Your dates are reserved straight away. You'll see how to pay on the next page." : "Nothing is charged now. The host replies to confirm, and you'll see how to pay."}</p>
    </form>
  );

  return (<>
    <p className="st-book-from">{b.quote ? <><b>{fmt(Math.round(b.quote.lines[0].amount / b.quote.nights * 100) / 100, b.quote.currency)}</b> / night</> : b.from ? <>From <b>{b.from}</b> / night</> : <b>Check availability</b>}</p>
    <button type="button" className="st-pill-field" onClick={() => setPickDates(!pickDates)} aria-expanded={pickDates}>
      <span aria-hidden="true" className="st-ico">{ICONS.calendar}</span>
      <span>{b.start && b.end ? `${nice(b.start)} – ${nice(b.end)}` : b.start ? `${nice(b.start)} – choose check-out` : "Select dates"}</span>
    </button>
    {(pickDates || (!b.end && b.open)) && <DateGrid />}
    <label className="st-pill-field">
      <span aria-hidden="true" className="st-ico">{ICONS.guests}</span>
      <select value={b.guests} onChange={(e) => b.setGuests(Number(e.target.value))} aria-label="Guests">{Array.from({ length: max }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} {n === 1 ? "guest" : "guests"}</option>)}</select>
    </label>
    {!b.end && <p className="st-small st-muted">Select dates and number of guests to see the total price.{b.cal && b.cal.minStay > 1 ? ` Minimum stay ${b.cal.minStay} nights.` : ""}</p>}
    {b.qErr && <p className="st-err">{b.qErr}</p>}
    {b.quote && <Lines q={b.quote} />}
    <div className="st-row-btns">
      <button type="button" className="st-btn ghost" disabled={!b.start || !b.end} onClick={() => go("inquiry")}>Send inquiry</button>
      <button type="button" className="st-btn" disabled={!b.quote} onClick={() => go("book")}>{b.instant ? "Book now" : "Request to book"}</button>
    </div>
    {(b.start || b.end) && <button type="button" className="st-link" onClick={b.clear}>Clear dates</button>}
  </>);
}

/** Wide screens: the card beside the page. Phones and tablets: a bar at the bottom that opens the card from below. */
export function BookPanel() {
  const b = useBook();
  useEffect(() => {
    if (!b.open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") b.setOpen(false); };
    window.addEventListener("keydown", k);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = ""; };
  }, [b]);
  return (<>
    <div className={`st-panel${b.open ? " open" : ""}`} role={b.open ? "dialog" : undefined} aria-modal={b.open || undefined} aria-label="Book this home">
      <div className="st-sheet-back" onClick={() => b.setOpen(false)} />
      <div className="st-book">
        <button type="button" className="st-sheet-x" onClick={() => b.setOpen(false)} aria-label="Close">×</button>
        <Card />
      </div>
    </div>
    <div className="st-mbar">
      <span>{b.quote ? <><b>{fmt(b.quote.total, b.quote.currency)}</b> total</> : <b className="st-small">Add dates for prices</b>}</span>
      <button type="button" className="st-btn ghost" onClick={() => b.setOpen(true)}>Check availability</button>
    </div>
  </>);
}

function Lines({ q }: { q: Quote }) {
  return (
    <dl className="st-lines">
      {q.lines.map((l) => <div key={l.label}><dt>{l.label}</dt><dd className={l.amount < 0 ? "st-minus" : undefined}>{l.amount < 0 ? "−" : ""}{fmt(Math.abs(l.amount), q.currency)}</dd></div>)}
      <div className="st-total"><dt>Total</dt><dd>{fmt(q.total, q.currency)}</dd></div>
    </dl>
  );
}

const ICONS = {
  calendar: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>,
  guests: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="9" cy="8" r="3.2" /><path d="M3 20c.6-3.5 3-5.5 6-5.5s5.4 2 6 5.5" /><path d="M16 5a3 3 0 0 1 0 6M18 14.5c1.6.6 2.7 2.4 3 5" /></svg>,
};
