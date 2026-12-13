"use client";
import { confirmBox } from "@/lib/dialog";
import { useCallback, useEffect, useMemo, useState } from "react";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";
import { Sheet } from "../onboarding/kit";

type Event = { name: string; from: string; to: string; pct: number };
type Settings = {
  property_id: string; enabled: boolean; push: boolean; base: number | null; floor: number | null; ceiling: number | null; currency: string; region: string;
  weekend_pct: number; holiday_pct: number; school_pct: number; season_pct: number; last_minute_days: number; last_minute_pct: number;
  far_days: number; far_pct: number; gap_pct: number; pace: boolean; events: Event[]; computed_at: string | null; pushed_at: string | null; push_error: string | null;
  area_type: Area | null; sunday_pct: number; auto_events: boolean; min_stay: number | null; gap_min: boolean;
};
type Area = "city" | "town" | "seaside" | "countryside";
const AREAS: Record<Area, string> = { city: "Big city", town: "Town", seaside: "Seaside", countryside: "Countryside" };
/** Same starting points as the engine (lib/pricing-market PRESETS), applied when the host changes the kind of area. */
const PRESETS: Record<Area, Partial<Settings>> = {
  city: { weekend_pct: 12, sunday_pct: -10, holiday_pct: 5, school_pct: 5, last_minute_pct: 15 },
  town: { weekend_pct: 12, sunday_pct: -8, holiday_pct: 10, school_pct: 8, last_minute_pct: 15 },
  seaside: { weekend_pct: 20, sunday_pct: -12, holiday_pct: 20, school_pct: 20, last_minute_pct: 12 },
  countryside: { weekend_pct: 20, sunday_pct: -10, holiday_pct: 20, school_pct: 15, last_minute_pct: 12 },
};
type Insight = {
  facts: { type: string | null; bedrooms: number | null; sleeps: number | null; amenities: string[]; postcode: string | null; city: string; area: string | null; group: boolean; standout: string[];
    place: { district: string; region: string; town: string | null; rural: boolean; nationalPark: string | null } | null; guessedArea: Area; profileBase: number | null };
  area: Area; areaName: string; comps: { median: number; low: number; high: number; homes: number; radiusKm: number } | null;
  events: { date: string; name: string; pct: number }[]; eventsOn: boolean; avgRate: number | null;
};
type Listing = { id: string; name: string; connected: boolean; settings: Settings; next30: number | null; free30: number | null };
type Factor = { k: string; label: string; pct: number };
type Night = { night: string; price: number | null; booked: boolean; factors: Factor[]; manual: number | null; pushed: number | null; min: number | null };
type Detail = { settings: Settings; suggestedBase: number | null; nights: Night[] };

const gbp = (n: number | null | undefined) => (n == null ? "–" : `£${Math.round(n).toLocaleString("en-GB")}`);
const ukToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const monthName = (m: string) => new Date(m + "-01T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const longDay = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const ago = (iso: string) => { const m = Math.round((Date.now() - +new Date(iso)) / 60000); return m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} days ago`; };
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function DynamicPricingPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide ios dp-page">
    {me.is_admin ? <Board /> : <section className="ios-card"><h1>Dynamic Pricing</h1><p className="muted">Only admins can change prices. Ask an admin for access.</p></section>}
  </div></main>}</StaffGate>;
}

function Board() {
  const [list, setList] = useState<Listing[] | null>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState("");
  const load = useCallback(() => api<{ listings: Listing[] }>("/api/pricing").then((r) => { setList(r.listings); setErr(""); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { try { const s = localStorage.getItem("dp:listing"); if (s) setSel(s); } catch { /* ignore */ } }, []);
  const cur = list?.find((l) => l.id === sel) ?? list?.[0];
  const pick = (id: string) => { setSel(id); try { localStorage.setItem("dp:listing", id); } catch { /* ignore */ } };
  const on = list?.filter((l) => l.settings.enabled).length ?? 0;

  return (
    <div className="col" style={{ gap: 14 }}>
      <header className="dp-head">
        <div className="grow"><h1>Dynamic Pricing</h1>
          <p className="muted">A price for every free night of the next 12 months, worked out again every morning from demand, seasons, holidays, events, how fast you&apos;re booking and gaps between stays.</p></div>
        {list && <span className="dp-count">{on} of {list.length} listing{list.length === 1 ? "" : "s"} on</span>}
      </header>
      {err && <p className="callout">{err}</p>}
      {!list ? <p className="muted">Loading…</p> : list.length === 0 ? <section className="ios-card"><p className="muted">Add a listing first.</p></section> : <>
        <div className="dp-tabs" role="tablist" aria-label="Listing">
          {list.map((l) => <button key={l.id} role="tab" aria-selected={cur?.id === l.id} onClick={() => pick(l.id)}>
            <i className={l.settings.enabled ? "on" : ""} aria-hidden="true" />{l.name}{l.settings.enabled && l.next30 ? <small>{gbp(l.next30)}</small> : null}</button>)}
        </div>
        {cur && <ListingPricing key={cur.id} l={cur} onChanged={load} />}
      </>}
    </div>
  );
}

function ListingPricing({ l, onChanged }: { l: Listing; onChanged: () => void }) {
  const today = ukToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [d, setD] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(""), [err, setErr] = useState(""), [msg, setMsg] = useState("");
  const [night, setNight] = useState<Night | null>(null);
  const [editing, setEditing] = useState(false);
  const last = addDays(today, 364).slice(0, 7);
  const from = month === today.slice(0, 7) ? today : `${month}-01`;
  const load = useCallback(() => api<Detail>(`/api/pricing/${l.id}?from=${today}&days=365`).then((r) => { setD(r); setErr(""); }).catch((e) => setErr(e.message)), [l.id, today]);
  useEffect(() => { load(); }, [load]);
  const s = d?.settings ?? l.settings;
  const [ins, setIns] = useState<Insight | null>(null);
  useEffect(() => { api<Insight>(`/api/pricing/${l.id}/insight`).then(setIns).catch(() => setIns(null)); }, [l.id, s.area_type]);

  async function save(body: Partial<Settings>, note?: string) {
    setBusy("save"); setErr(""); setMsg("");
    try {
      const r = await api<{ priced: number; sent: number; pushError: string | null }>(`/api/pricing/${l.id}`, { method: "PUT", body });
      setMsg(note ?? (body.enabled === false ? "Dynamic Pricing switched off for this listing." : `Prices updated for ${r.priced} nights${r.sent ? `, ${r.sent} sent to the booking sites` : ""}.`));
      if (r.pushError) setErr(`Prices are worked out, but sending them failed: ${r.pushError}`);
      await load(); onChanged();
      return true;
    } catch (e) { setErr((e as Error).message); return false; } finally { setBusy(""); }
  }
  async function runNow() {
    setBusy("run"); setErr(""); setMsg("");
    try {
      const r = await api<{ priced: number; sent: number; pushError: string | null }>(`/api/pricing/${l.id}/run`, { method: "POST" });
      setMsg(`Updated ${r.priced} nights${r.sent ? `, ${r.sent} changed prices sent to the booking sites` : ""}.`);
      if (r.pushError) setErr(`Sending to the booking sites failed: ${r.pushError}`);
      await load(); onChanged();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }

  const byDay = useMemo(() => new Map((d?.nights ?? []).map((n) => [n.night, n])), [d]);
  const [y, m] = month.split("-").map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  while (cells.length % 7) cells.push(null);
  const inMonth = (d?.nights ?? []).filter((n) => n.night.startsWith(month) && n.night >= from);
  const free = inMonth.filter((n) => !n.booked && n.price != null);
  const avg = free.length ? free.reduce((t, n) => t + (n.price ?? 0), 0) / free.length : null;
  const base = s.base ?? d?.suggestedBase ?? null;
  const tone = (p: number) => { if (!base) return ""; const r = p / base; return r >= 1.3 ? "hi3" : r >= 1.12 ? "hi2" : r >= 1.03 ? "hi1" : r <= 0.8 ? "lo2" : r <= 0.95 ? "lo1" : ""; };
  const shift = (by: number) => { const x = new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7); if (x >= today.slice(0, 7) && x <= last) setMonth(x); };

  if (!s.enabled) return (<div className="col" style={{ gap: 12 }}>
    <About l={l} ins={ins} base={s.base ?? d?.suggestedBase ?? null} />
    <section className="ios-card dp-off">
      <b>Dynamic Pricing is off for {l.name}</b>
      <p className="muted small">Switch it on and TrustiHost works out a price for every free night of the next 12 months, then updates them every morning. Nothing is sent to the booking sites until you choose to.</p>
      <label className="field"><span className="label">Base price: a quiet weeknight (£)</span>
        <input inputMode="decimal" defaultValue={s.base ?? d?.suggestedBase ?? ""} id={`base-${l.id}`} placeholder={d?.suggestedBase ? String(d.suggestedBase) : "e.g. 110"} />
        {d?.suggestedBase && <span className="muted small">Your average over the last year was {gbp(d.suggestedBase)} a night.</span>}</label>
      {err && <p className="callout small">{err}</p>}
      <button className="btn primary" disabled={!!busy} onClick={() => save({ enabled: true, base: Number((document.getElementById(`base-${l.id}`) as HTMLInputElement)?.value) || (s.base ?? d?.suggestedBase ?? undefined) } as Partial<Settings>)}>
        {busy ? "Working out prices…" : "Switch on Dynamic Pricing"}</button>
    </section>
  </div>);

  return (
    <div className="col" style={{ gap: 12 }}>
      <section className="ios-card dp-status">
        <div className="dp-status-row">
          <div className="grow">
            <b>{l.name}</b>
            <span className="muted small">Base {gbp(s.base)}{s.floor ? ` · never below ${gbp(s.floor)}` : ""}{s.ceiling ? ` · never above ${gbp(s.ceiling)}` : ""}</span>
            <span className="small">{s.computed_at ? `Updated ${ago(s.computed_at)} · next update tomorrow morning` : "Not worked out yet"}</span>
          </div>
          <div className="dp-actions">
            <button className="ios-btn" disabled={!!busy} onClick={runNow}>{busy === "run" ? "Updating…" : "Update now"}</button>
            <button className="ios-btn" onClick={() => setEditing(true)}>Settings</button>
          </div>
        </div>
        <label className={`dp-switch${!l.connected ? " off" : ""}`}>
          <input type="checkbox" checked={s.push} disabled={!!busy || !l.connected}
            onChange={async (e) => (!e.target.checked || (await confirmBox("Send these prices to Airbnb, Booking.com and Vrbo?\n\nTrustiHost will change this listing's nightly prices on the booking sites every morning. Nights you've already sold aren't touched."))) && save({ push: e.target.checked }, e.target.checked ? "Prices will now be sent to the booking sites every morning." : "Prices are no longer sent to the booking sites.")} />
          <span><b>Send to booking sites</b>
            <small className="muted">{!l.connected ? "Connect this listing to Airbnb, Booking.com or Vrbo in Integrations first." : s.push ? `On: Airbnb, Booking.com and Vrbo get these prices every morning${s.pushed_at ? ` (last sent ${ago(s.pushed_at)})` : ""}.` : "Off: prices are only suggestions in TrustiHost."}</small></span>
        </label>
        {s.push && s.push_error && <p className="callout small">Sending failed: {s.push_error}</p>}
        {msg && <p className="callout small ok">{msg}</p>}
        {err && <p className="callout small">{err}</p>}
      </section>

      <About l={l} ins={ins} base={s.base} />

      <section className="ios-card dp-cal">
        <div className="dp-cal-head">
          <button onClick={() => shift(-1)} disabled={month <= today.slice(0, 7)} aria-label="Previous month">‹</button>
          <div className="grow"><b>{monthName(month)}</b><span className="muted small">{free.length} free night{free.length === 1 ? "" : "s"}{avg ? ` · average ${gbp(avg)}` : ""}</span></div>
          <button onClick={() => shift(1)} disabled={month >= last} aria-label="Next month">›</button>
        </div>
        <div className="dp-grid">
          {WEEK.map((w) => <div key={w} className="dp-wd">{w}</div>)}
          {cells.map((c, i) => {
            if (!c) return <div key={i} className="dp-day empty" />;
            const n = byDay.get(c);
            const past = c < today;
            if (past || !n) return <div key={i} className="dp-day past"><span className="dp-n">{Number(c.slice(8))}</span></div>;
            if (n.booked) return <div key={i} className="dp-day booked"><span className="dp-n">{Number(c.slice(8))}</span><small>Booked</small></div>;
            const big = n.factors.filter((f) => f.k !== "season" && f.k !== "minstay").sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))[0];
            const short = n.factors.some((f) => f.k === "minstay");
            return (
              <button key={i} className={`dp-day ${n.price != null ? tone(n.price) : ""}${c === today ? " today" : ""}${n.manual != null ? " manual" : ""}`} onClick={() => setNight(n)}
                aria-label={`${longDay(c)}: ${gbp(n.price)}`}>
                <span className="dp-n">{Number(c.slice(8))}</span>
                <b>{gbp(n.price)}</b>
                {n.manual != null ? <small>Your price</small> : big ? <small className={big.pct > 0 ? "up" : "down"}>{big.pct > 0 ? "+" : ""}{big.pct}%</small> : null}
                {short && n.min != null && <em className="dp-min" title={`${n.min}-night stays allowed`}>{n.min}n</em>}
                {s.push && n.price != null && n.pushed !== n.price && <i className="dp-pending" title="Not sent yet" />}
              </button>
            );
          })}
        </div>
        <div className="dp-key small muted"><span className="lo2" />Cheaper<span className="hi1" />Busier<span className="hi3" />Peak<span className="dp-k-manual" />Your price · <b>1n</b> shorter minimum stay · Tap a night to see why</div>
      </section>

      {night && <NightSheet l={l} n={night} s={s} onClose={() => setNight(null)} onSaved={async () => { setNight(null); await load(); }} />}
      {editing && <SettingsSheet s={s} guessed={ins?.facts.guessedArea ?? "town"} suggested={d?.suggestedBase ?? null} onClose={() => setEditing(false)} onSave={async (b) => { if (await save(b)) setEditing(false); }} busy={busy === "save"} />}
    </div>
  );
}

/** What pricing knows about the listing: details, area, similar homes nearby and big events. */
function About({ l, ins, base }: { l: Listing; ins: Insight | null; base: number | null }) {
  if (!ins) return null;
  const f = ins.facts;
  const missing = [!f.postcode && "postcode", f.bedrooms == null && "bedrooms", f.sleeps == null && "how many it sleeps", !f.type && "type of home"].filter(Boolean) as string[];
  const where = f.place ? [f.place.town, f.place.district, f.place.region].filter((x, i, a) => x && a.indexOf(x) === i).join(", ") : f.city || null;
  const pos = ins.comps && base ? Math.round(((base - ins.comps.median) / ins.comps.median) * 100) : null;
  return (
    <section className="ios-card dp-about">
      <div className="dp-about-grid">
        <div><span className="muted small">Home</span><b>{[f.type, f.bedrooms != null && `${f.bedrooms} bed${f.bedrooms === 1 ? "" : "s"}`, f.sleeps != null && `sleeps ${f.sleeps}`].filter(Boolean).join(" · ") || "Details missing"}</b>
          {f.standout.length > 0 && <small className="muted">{f.standout.join(", ")}</small>}</div>
        <div><span className="muted small">Where</span><b>{where || "No postcode yet"}</b>{f.postcode && <small className="muted">{f.postcode}{f.place?.nationalPark ? ` · ${f.place.nationalPark}` : f.place?.rural ? " · rural" : ""}</small>}</div>
        <div><span className="muted small">Priced as</span><b>{ins.areaName}{f.group ? " · group home" : ""}</b><small className="muted">{ins.area === f.guessedArea ? "From the postcode. Change in Settings." : "Set by you."}</small></div>
        <div><span className="muted small">Similar homes nearby</span>
          {ins.comps ? <><b>{gbp(ins.comps.median)} a night</b><small className="muted">{ins.comps.homes} homes within {ins.comps.radiusKm} km earn {gbp(ins.comps.low)}–{gbp(ins.comps.high)}{pos != null ? `. Your base is ${pos === 0 ? "the same" : `${Math.abs(pos)}% ${pos > 0 ? "above" : "below"}`}.` : "."}</small></>
            : <><b className="muted">Not enough yet</b><small className="muted">Shown once 5 similar homes nearby are on TrustiHost.</small></>}</div>
      </div>
      {ins.avgRate && <p className="muted small" style={{ margin: 0 }}>This listing&apos;s own bookings averaged {gbp(ins.avgRate)} a night over the last year.</p>}
      {ins.events.length > 0 && <div className="dp-events"><span className="muted small">Big events nearby, priced in automatically:</span>
        <div>{ins.events.map((e) => <span key={e.date + e.name} className="dp-ev"><b>{new Date(e.date + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}</b> {e.name} <i>+{e.pct}%</i></span>)}</div></div>}
      {missing.length > 0 && <p className="callout small">Add the {missing.join(", ")} in <a href={`/staff/properties/${l.id}`}>this listing&apos;s details</a> so prices fit the home and its area.</p>}
    </section>
  );
}

function NightSheet({ l, n, s, onClose, onSaved }: { l: Listing; n: Night; s: Settings; onClose: () => void; onSaved: () => void }) {
  const [price, setPrice] = useState(n.manual != null ? String(n.manual) : "");
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function set(p: number | null) {
    setBusy(true); setErr("");
    try { const r = await api<{ pushError: string | null }>(`/api/pricing/${l.id}/nights`, { body: { nights: [n.night], price: p } }); if (r.pushError) setErr(r.pushError); else onSaved(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Sheet title={longDay(n.night)} sub={l.name} onClose={onClose}>
      <div className="dp-night">
        <div className="dp-night-price"><b>{gbp(n.price)}</b><span className="muted small">{n.manual != null ? "Your price" : "Dynamic price"}</span></div>
        <ul className="dp-why">
          <li><span>Base price</span><b>{gbp(s.base)}</b></li>
          {n.factors.map((f, i) => <li key={i}><span>{f.label}</span>{f.k === "minstay" ? <b>{n.min} night{n.min === 1 ? "" : "s"} min</b> : <b className={f.pct > 0 ? "up" : "down"}>{f.pct > 0 ? "+" : ""}{f.pct}%</b>}</li>)}
          {n.factors.length === 0 && <li className="muted"><span>No changes: a normal night</span></li>}
          {s.floor != null && <li className="muted small"><span>Never below</span><b>{gbp(s.floor)}</b></li>}
          {s.ceiling != null && <li className="muted small"><span>Never above</span><b>{gbp(s.ceiling)}</b></li>}
        </ul>
        {s.push && <p className="muted small">{n.pushed === n.price ? "✓ On the booking sites at this price." : "Will be sent to the booking sites with the next update."}</p>}
        <label className="field"><span className="label">Set your own price for this night (£)</span>
          <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={n.price != null ? String(n.price) : "e.g. 150"} /></label>
        {err && <p className="callout small">{err}</p>}
        <div className="row" style={{ gap: 8, justifyContent: "space-between" }}>
          {n.manual != null ? <button className="ap-link" disabled={busy} onClick={() => set(null)}>Use the dynamic price again</button> : <span />}
          <button className="btn primary" disabled={busy || !(Number(price) > 0)} onClick={() => set(Number(price))}>{busy ? "Saving…" : "Save my price"}</button>
        </div>
      </div>
    </Sheet>
  );
}

function SettingsSheet({ s, guessed, suggested, busy, onClose, onSave }: { s: Settings; guessed: Area; suggested: number | null; busy: boolean; onClose: () => void; onSave: (b: Partial<Settings>) => void }) {
  const [f, setF] = useState({ ...s, base: s.base ?? suggested });
  const [events, setEvents] = useState<Event[]>(s.events);
  const n = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value === "" ? null : Number(e.target.value) });
  const pct = (k: keyof Settings, label: string, help: string, min = -50, max = 100) => (
    <label className="field dp-pct"><span className="label">{label}</span>
      <div className="dp-pct-row"><input type="number" min={min} max={max} value={f[k] as number} onChange={n(k)} /><span>%</span></div>
      <span className="muted small">{help}</span></label>
  );
  return (
    <Sheet title="Pricing settings" sub="Changes are applied straight away to every free night." onClose={onClose}>
      <div className="bl-form dp-form">
        <div className="dp-three">
          <label className="field"><span className="label">Base price (£)</span><input inputMode="decimal" value={f.base ?? ""} onChange={n("base")} />
            <span className="muted small">A quiet weeknight{suggested ? `. Your average: ${gbp(suggested)}` : ""}.</span></label>
          <label className="field"><span className="label">Lowest price (£)</span><input inputMode="decimal" value={f.floor ?? ""} onChange={n("floor")} placeholder="No limit" /></label>
          <label className="field"><span className="label">Highest price (£)</span><input inputMode="decimal" value={f.ceiling ?? ""} onChange={n("ceiling")} placeholder="No limit" /></label>
        </div>
        <label className="field"><span className="label">Kind of area</span>
          <select value={f.area_type ?? ""} onChange={(e) => { const a = (e.target.value || null) as Area | null; setF({ ...f, area_type: a, ...PRESETS[a ?? guessed] }); }}>
            <option value="">Work it out from the postcode ({AREAS[guessed]})</option>
            {(Object.keys(AREAS) as Area[]).map((a) => <option key={a} value={a}>{AREAS[a]}</option>)}
          </select>
          <span className="muted small">Sets the seasons (seaside homes peak much harder in summer than city flats) and the starting percentages below.</span></label>
        <h3 className="dp-h">Demand</h3>
        {pct("weekend_pct", "Friday and Saturday nights", "Added to weekend nights.")}
        {pct("sunday_pct", "Sunday nights", "Usually the quietest night. Use a minus number.", -50, 50)}
        {pct("holiday_pct", "Bank holiday weekends", "The night before a bank holiday and the weekend before a Monday one. Christmas and New Year's Eve get at least +25% and +40%.")}
        {pct("school_pct", "School holidays", "England's usual school holidays and half-terms.")}
        {pct("season_pct", "Season strength", "100% follows a typical UK year (quieter January, busier August), mixed with your own history once there's enough. 0% switches seasons off.", 0, 200)}
        <label className="field"><span className="label">Region for bank holidays</span>
          <select value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })}>
            <option value="england-and-wales">England and Wales</option><option value="scotland">Scotland</option><option value="northern-ireland">Northern Ireland</option>
          </select></label>
        <h3 className="dp-h">Timing</h3>
        <div className="dp-two">
          <label className="field"><span className="label">Last-minute: within (days)</span><input type="number" min={0} max={60} value={f.last_minute_days} onChange={n("last_minute_days")} /></label>
          {pct("last_minute_pct", "Last-minute discount", "Biggest on the night itself, easing off as it gets further away.", 0, 60)}
        </div>
        <div className="dp-two">
          <label className="field"><span className="label">Far ahead: from (days)</span><input type="number" min={14} max={365} value={f.far_days} onChange={n("far_days")} /></label>
          {pct("far_pct", "Far-ahead change", "Use a minus number for an early-bird discount, or plus to charge more.", -50, 50)}
        </div>
        <h3 className="dp-h">Filling gaps</h3>
        <div className="dp-two">
          <label className="field"><span className="label">Usual minimum stay (nights)</span><input type="number" min={1} max={30} value={f.min_stay ?? ""} placeholder="From the listing, else 2" onChange={n("min_stay")} /></label>
          <label className="dp-check" style={{ alignSelf: "end" }}><input type="checkbox" checked={f.gap_min} onChange={(e) => setF({ ...f, gap_min: e.target.checked })} />
            <span><b>Shorter stays to fill gaps</b><small className="muted">A gap shorter than your minimum stay can be booked for exactly that long, even one night. Last-minute nights allow one night too.</small></span></label>
        </div>
        {pct("gap_pct", "Gap-night discount", "For a single free night between two stays (half for two nights).", 0, 60)}
        <label className="dp-check"><input type="checkbox" checked={f.pace} onChange={(e) => setF({ ...f, pace: e.target.checked })} />
          <span><b>Follow booking pace</b><small className="muted">In the next 90 days, raise prices when nights around it book faster than usual, and lower them when they don&apos;t.</small></span></label>
        <h3 className="dp-h">Local events</h3>
        <label className="dp-check"><input type="checkbox" checked={f.auto_events} onChange={(e) => setF({ ...f, auto_events: e.target.checked })} />
          <span><b>Add big events nearby automatically</b><small className="muted">Concerts and matches at stadiums and arenas within 10 miles.</small></span></label>
        <p className="muted small">Add your own too: festivals, graduations, conferences, anything that fills your area.</p>
        {events.map((e, i) => (
          <div key={i} className="dp-event">
            <input value={e.name} placeholder="e.g. Wimbledon" onChange={(x) => setEvents(events.map((y, j) => (j === i ? { ...y, name: x.target.value } : y)))} />
            <input type="date" value={e.from} onChange={(x) => setEvents(events.map((y, j) => (j === i ? { ...y, from: x.target.value, to: y.to < x.target.value ? x.target.value : y.to } : y)))} />
            <input type="date" value={e.to} min={e.from} onChange={(x) => setEvents(events.map((y, j) => (j === i ? { ...y, to: x.target.value } : y)))} />
            <div className="dp-pct-row"><input type="number" value={e.pct} onChange={(x) => setEvents(events.map((y, j) => (j === i ? { ...y, pct: Number(x.target.value) } : y)))} /><span>%</span></div>
            <button className="ap-link small" onClick={() => setEvents(events.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <button className="ap-link" onClick={() => { const t = ukToday(); setEvents([...events, { name: "", from: t, to: t, pct: 30 }]); }}>+ Add an event</button>
        <div className="row" style={{ gap: 8, justifyContent: "space-between", marginTop: 8 }}>
          <button className="ap-link" style={{ color: "#9b2c2c" }} onClick={async () => (await confirmBox("Switch off Dynamic Pricing for this listing? Prices already on the booking sites stay as they are.")) && onSave({ enabled: false, push: false })}>Switch off</button>
          <button className="btn primary" disabled={busy} onClick={() => onSave({ ...f, events })}>{busy ? "Saving…" : "Save and update prices"}</button>
        </div>
      </div>
    </Sheet>
  );
}
