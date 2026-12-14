"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";
import { alertBox } from "@/lib/dialog";

type Month = { month: string; revenue: number; cleaning: number; net: number; stays: number; upcoming: boolean };
type Stay = { id: string; listing: string; guest: string; channel: string; check_in: string; check_out: string; nights: number;
  revenue: number; estimated: boolean; cleaning: number; net: number; upcoming: boolean };
type Home = { id: string; name: string; city: string; listings: number; clean: number; cleanIsDefault: boolean;
  revenue: number; cleaning: number; net: number; stays: number; nights: number; estimated: number; months: Month[]; list: Stay[] };
type Data = { from: string; to: string; today: string; months: string[]; homes: Home[]; total: { revenue: number; cleaning: number; net: number; stays: number } };

const gbp = (n: number) => `${n < 0 ? "−" : ""}£${Math.abs(Math.round(n)).toLocaleString("en-GB")}`;
const mon = (m: string, long = false) => new Date(m + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: long ? "long" : "short", ...(long ? { year: "numeric" } : {}), timeZone: "UTC" });
const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const shift = (m: string, n: number) => { const d = new Date(m + "-01T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
const thisMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" }).slice(0, 7);
const SITE: Record<string, string> = { airbnb: "Airbnb", booking: "Booking.com", vrbo: "Vrbo", direct: "Direct", expedia: "Expedia", manual: "Added by you" };

const RANGES = [
  { key: "12m", label: "Last 12 months", range: () => [shift(thisMonth(), -11), thisMonth()] },
  { key: "year", label: `This year`, range: () => [`${thisMonth().slice(0, 4)}-01`, `${thisMonth().slice(0, 4)}-12`] },
  { key: "ahead", label: "Next 6 months", range: () => [thisMonth(), shift(thisMonth(), 5)] },
] as const;

export default function FinancePage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide fin">
    {me.is_admin ? <Finance /> : <p className="callout">Only admins can see Finance.</p>}
  </div></main>}</StaffGate>;
}

function Finance() {
  const [range, setRange] = useState<(typeof RANGES)[number]["key"]>("12m");
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    const [from, to] = RANGES.find((r) => r.key === range)!.range();
    setErr("");
    api<Data>(`/api/finance?from=${from}&to=${to}`).then(setData).catch((e) => setErr(e.message));
  }, [range]);
  useEffect(() => { load(); }, [load]);

  return <>
    <header className="fin-head">
      <div>
        <h1>Finance</h1>
        <p className="muted">Revenue from the stays Best Bookings keeps, home by home, less a turnover clean after each stay.</p>
      </div>
      <div className="fin-tabs" role="tablist" aria-label="Period">
        {RANGES.map((r) => <button key={r.key} role="tab" aria-selected={range === r.key} onClick={() => setRange(r.key)}>{r.label}</button>)}
      </div>
    </header>
    {err && <p className="callout">{err}</p>}
    {!data && !err && <p className="muted">Working out your numbers…</p>}
    {data && (data.homes.length === 0
      ? <section className="fin-empty"><h2>No homes yet</h2><p className="muted">Finance uses the homes you set up in Best Bookings. Group each home&apos;s listings there and its revenue appears here.</p><Link className="btn primary" href="/best-bookings">Go to Best Bookings</Link></section>
      : <>
        <Summary d={data} />
        {data.homes.map((h) => <HomeCard key={h.id} h={h} onSaved={load} />)}
      </>)}
  </>;
}

function Summary({ d }: { d: Data }) {
  const max = Math.max(1, ...d.homes.map((h) => h.revenue));
  return <section className="fin-sum">
    <div className="fin-figs">
      <div><span>Revenue</span><b>{gbp(d.total.revenue)}</b><small>{plural(d.total.stays, "stay")} · {mon(d.from)}–{mon(d.to, true)}</small></div>
      <div><span>Turnover cleaning</span><b>{gbp(-d.total.cleaning)}</b><small>{plural(d.total.stays, "clean")}</small></div>
      <div className="net"><span>After cleaning</span><b>{gbp(d.total.net)}</b><small>{plural(d.homes.length, "home")}</small></div>
    </div>
    {d.homes.length > 1 && <div className="fin-rank" aria-label="Each home's revenue">
      {d.homes.map((h) => <a key={h.id} href={`#home-${h.id}`} className="fin-rank-row">
        <span className="fin-rank-name">{h.name}</span>
        <span className="fin-rank-bar" aria-hidden="true">
          <i className="n" style={{ width: `${(Math.max(0, h.net) / max) * 100}%` }} />
          <i className="c" style={{ width: `${(Math.min(h.cleaning, h.revenue) / max) * 100}%` }} />
        </span>
        <b>{gbp(h.net)}</b>
      </a>)}
      <Legend />
    </div>}
  </section>;
}

function Legend({ upcoming }: { upcoming?: boolean }) {
  return <div className="fin-legend">
    <span><i className="n" />After cleaning</span>
    <span><i className="c" />Cleaning</span>
    {upcoming && <span><i className="u" />Booked ahead</span>}
  </div>;
}

function HomeCard({ h, onSaved }: { h: Home; onSaved: () => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState(false);
  const [clean, setClean] = useState(String(h.clean));
  const [busy, setBusy] = useState(false);
  const max = useMemo(() => Math.max(1, ...h.months.map((m) => m.revenue)), [h.months]);
  const nice = niceMax(max);
  const hasAhead = h.months.some((m) => m.upcoming && m.stays);

  async function save() {
    setBusy(true);
    try { await api(`/api/best-bookings/groups/${h.id}`, { method: "PATCH", body: { changeover: clean } }); setEdit(false); onSaved(); }
    catch (e) { await alertBox((e as Error).message); }
    finally { setBusy(false); }
  }

  const m = hover === null ? null : h.months[hover];
  return <section className="fin-home" id={`home-${h.id}`}>
    <div className="fin-home-top">
      <div>
        <h2>{h.name}</h2>
        <p className="muted small">{[h.city, plural(h.listings, "listing"), plural(h.stays, "stay"), plural(h.nights, "night")].filter(Boolean).join(" · ")}</p>
      </div>
      <div className="fin-clean">
        {edit ? <form onSubmit={(e) => { e.preventDefault(); save(); }}>
          <label>Clean per turnover <span>£<input inputMode="decimal" value={clean} onChange={(e) => setClean(e.target.value)} autoFocus /></span></label>
          <button className="btn primary small" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
          <button type="button" className="btn small" onClick={() => { setEdit(false); setClean(String(h.clean)); }}>Cancel</button>
        </form> : <button className="fin-cleanbtn" onClick={() => setEdit(true)}>£{h.clean} clean per turnover{h.cleanIsDefault ? " (standard)" : ""} · Change</button>}
      </div>
    </div>
    <div className="fin-figs small">
      <div><span>Revenue</span><b>{gbp(h.revenue)}</b></div>
      <div><span>Cleaning</span><b>{gbp(-h.cleaning)}</b><small>{h.stays} × £{h.clean}</small></div>
      <div className="net"><span>After cleaning</span><b>{gbp(h.net)}</b></div>
    </div>

    <div className="fin-chart" onMouseLeave={() => setHover(null)}>
      <div className="fin-y" aria-hidden="true"><span style={{ bottom: "100%" }}>{gbp(nice)}</span><span style={{ bottom: "50%" }}>{gbp(nice / 2)}</span><span style={{ bottom: 0 }}>£0</span></div>
      <div className="fin-plot" role="img" aria-label={`${h.name}: revenue by month, ${gbp(h.revenue)} in total, ${gbp(h.net)} after cleaning`}>
        <i className="fin-grid" style={{ bottom: "100%" }} /><i className="fin-grid" style={{ bottom: "50%" }} />
        {h.months.map((x, i) => {
          const net = Math.max(0, x.net), cl = Math.min(x.cleaning, x.revenue);
          return <button key={x.month} className={`fin-col${x.upcoming ? " ahead" : ""}${hover === i ? " on" : ""}`}
            onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onClick={() => setHover(i)}
            aria-label={`${mon(x.month, true)}: ${gbp(x.revenue)} revenue, ${gbp(-x.cleaning)} cleaning, ${gbp(x.net)} after cleaning`}>
            <span className="fin-stack" style={{ height: `${(x.revenue / nice) * 100}%` }}>
              {cl > 0 && <i className="c" style={{ flexGrow: cl }} />}
              {net > 0 && <i className="n" style={{ flexGrow: net }} />}
            </span>
            <small>{mon(x.month)}</small>
          </button>;
        })}
        {m && <div className={`fin-tip${hover! > h.months.length / 2 ? " left" : ""}`} style={{ left: `${((hover! + .5) / h.months.length) * 100}%` }}>
          <b>{mon(m.month, true)}{m.upcoming ? " · booked ahead" : ""}</b>
          <span>Revenue <em>{gbp(m.revenue)}</em></span>
          <span>Cleaning <em>{gbp(-m.cleaning)}</em></span>
          <span className="net">After cleaning <em>{gbp(m.net)}</em></span>
          <small>{plural(m.stays, "stay")}</small>
        </div>}
      </div>
    </div>
    <Legend upcoming={hasAhead} />
    {h.estimated > 0 && <p className="muted small fin-note">{plural(h.estimated, "stay")} had no price from the booking site, so {h.estimated === 1 ? "its" : "their"} revenue is estimated from this home&apos;s average nightly rate (marked ~).</p>}

    <button className="fin-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide" : "Show"} the {plural(h.list.length, "stay")}</button>
    {open && <div className="fin-table-wrap"><table className="fin-table">
      <thead><tr><th>Stay</th><th>Listing</th><th className="r">Revenue</th><th className="r">Cleaning</th><th className="r">After cleaning</th></tr></thead>
      <tbody>{h.list.map((x) => <tr key={x.id} className={x.upcoming ? "ahead" : ""}>
        <td><b>{x.guest}</b><small>{day(x.check_in)} – {day(x.check_out)} · {plural(x.nights, "night")} · {SITE[x.channel] ?? x.channel}{x.upcoming ? " · upcoming" : ""}</small></td>
        <td>{x.listing}</td>
        <td className="r">{x.estimated ? "~" : ""}{gbp(x.revenue)}</td>
        <td className="r">{gbp(-x.cleaning)}</td>
        <td className="r"><b>{gbp(x.net)}</b></td>
      </tr>)}</tbody>
    </table></div>}
  </section>;
}

/** A round number just above the biggest month, so the axis reads £2,000 rather than £1,873. */
function niceMax(n: number) {
  const p = Math.pow(10, Math.floor(Math.log10(n)));
  for (const s of [1, 2, 2.5, 5, 10]) if (s * p >= n) return s * p;
  return 10 * p;
}
