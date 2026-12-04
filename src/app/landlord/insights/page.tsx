"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/components/client";
import { cash, monthLabel } from "@/components/StatementPaper";
import { LandlordNav, Top, type Me } from "../shared";

type M = { month: string; gross: number; fee: number; net: number; stays: number; nights: number; missing: number; final: boolean };
type Data = { year: number; years: number[]; currency: string; fee_percent: number; current: string; months: M[];
  totals: { gross: number; fee: number; net: number; stays: number; nights: number }; previous: { year: number; months: { month: string; net: number }[]; net: number } };

const short = (m: string) => new Date(m + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
/** Rounded money for axis ticks and bar labels: £1.2k, £850. */
const compact = (p: number, c: string) => new Intl.NumberFormat("en-GB", { style: "currency", currency: c, notation: "compact", maximumFractionDigits: 1 }).format(p / 100);

const whole = (p: number, c: string) => new Intl.NumberFormat("en-GB", { style: "currency", currency: c, maximumFractionDigits: 0 }).format(p / 100);

export default function Insights() {
  const [me, setMe] = useState<Me | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api<{ me: Me | null }>("/api/landlord/me").then((r) => { if (!r.me) window.location.href = "/landlord"; else setMe(r.me); }).catch((e) => setErr(e.message)); }, []);
  useEffect(() => { if (!me) return; setD(null); api<Data>(`/api/landlord/insights${year ? `?year=${year}` : ""}`).then(setD).catch((e) => setErr(e.message)); }, [me, year]);
  if (!me) return <main className="ll-page">{err ? <p className="callout">{err}</p> : <p className="muted">Loading…</p>}</main>;
  return (
    <main className="ll-page">
      <Top me={me} />
      {me.see_cleaning || me.see_maintenance ? <LandlordNav me={me} at="/landlord/insights" /> : null}
      <div>{!(me.see_cleaning || me.see_maintenance) && <Link href="/landlord" className="small">‹ Home</Link>}<h1 style={{ margin: "4px 0 0" }}>Insights</h1>
        <p className="muted small">What your homes earned, by the month guests arrived. Your share is what guests paid, minus our {me.fee_percent}% fee.</p></div>
      {err && <p className="callout">{err}</p>}
      {d && d.years.length > 1 && <div className="ios-seg ll-years" role="group" aria-label="Year">{d.years.map((y) => <button key={y} aria-pressed={y === d.year} onClick={() => setYear(y)}>{y}</button>)}</div>}
      {!d ? <p className="muted">Loading…</p> : <Body d={d} />}
    </main>
  );
}

function Body({ d }: { d: Data }) {
  const c = d.currency;
  const thisYear = d.year === Number(d.current.slice(0, 4));
  const now = d.months.find((m) => m.month === d.current);
  const lastMonth = thisYear ? d.months.filter((m) => m.month < d.current).at(-1) : undefined;
  // Fair comparison: the same months of last year (Jan to this month when looking at this year).
  const upTo = d.months.length;
  const prevSame = d.previous.months.slice(0, upTo).reduce((n, m) => n + m.net, 0);
  const change = prevSame > 0 ? Math.round(((d.totals.net - prevSame) / prevSame) * 100) : null;
  const best = d.months.reduce<M | null>((b, m) => (m.net > (b?.net ?? 0) ? m : b), null);
  const missing = d.months.reduce((n, m) => n + m.missing, 0);
  return (<>
    <div className="cl-stats inv-stats ll-ins-stats">
      {thisYear && <div className="cl-stat ready"><b>{cash(now?.net ?? 0, c)}</b><span>Your share this month so far</span>{lastMonth && <small className="muted">{monthLabel(lastMonth.month).split(" ")[0]}: {cash(lastMonth.net, c)}</small>}</div>}
      <div className="cl-stat ready"><b>{cash(d.totals.net, c)}</b><span>Your share in {d.year}{thisYear ? " so far" : ""}</span>
        {change !== null && <small className="muted">{change === 0 ? "Same as" : `${Math.abs(change)}% ${change > 0 ? "more than" : "less than"}`} {thisYear ? `this point in ${d.previous.year}` : d.previous.year}</small>}</div>
      <div className="cl-stat"><b>{cash(d.totals.gross, c)}</b><span>Guests paid in {d.year}</span><small className="muted">{d.totals.stays} stay{d.totals.stays === 1 ? "" : "s"} · {d.totals.nights} night{d.totals.nights === 1 ? "" : "s"}</small></div>
      {!thisYear && <div className="cl-stat"><b>{best ? cash(best.net, c) : "–"}</b><span>Best month</span><small className="muted">{best ? monthLabel(best.month).split(" ")[0] : "No stays"}</small></div>}
    </div>

    <section className="ios-card">
      <div className="cl-topline"><h3>Your share by month, {d.year}</h3></div>
      <Chart d={d} />
      {missing > 0 && <p className="muted small">{missing} stay{missing === 1 ? " doesn't" : "s don't"} have a price yet, so {missing === 1 ? "it isn't" : "they aren't"} counted. Your property manager adds these before your statement is sent.</p>}
    </section>

    <section className="ios-card">
      <h3>Month by month</h3>
      <div className="ll-ins-table" role="table" aria-label={`Earnings by month, ${d.year}`}>
        <div className="ll-ins-row head" role="row"><span role="columnheader">Month</span><span role="columnheader">Stays</span><span role="columnheader">Guests paid</span><span role="columnheader">Our fee</span><span role="columnheader">Your share</span></div>
        {[...d.months].reverse().map((m) => (
          <Link key={m.month} href={`/landlord/statements/${m.month}`} className="ll-ins-row" role="row">
            <span role="cell"><b>{monthLabel(m.month).split(" ")[0]}</b>{m.month === d.current ? <small className="muted"> so far</small> : !m.final ? <small className="muted ll-nost"> · no statement yet</small> : null}</span>
            <span role="cell">{m.stays}</span><span role="cell">{cash(m.gross, c)}</span><span role="cell" className="muted">{cash(m.fee, c)}</span><span role="cell"><b>{cash(m.net, c)}</b></span>
          </Link>
        ))}
        <div className="ll-ins-row total" role="row"><span role="cell"><b>{thisYear ? `${d.year} so far` : `${d.year} total`}</b></span><span role="cell">{d.totals.stays}</span><span role="cell">{cash(d.totals.gross, c)}</span><span role="cell" className="muted">{cash(d.totals.fee, c)}</span><span role="cell"><b>{cash(d.totals.net, c)}</b></span></div>
      </div>
    </section>
  </>);
}

/** 12 bars, Jan–Dec. Months still to come are shown as empty slots. Hover or tap a bar for the details. */
function Chart({ d }: { d: Data }) {
  const c = d.currency;
  const [hover, setHover] = useState<string | null>(null);
  const all = Array.from({ length: 12 }, (_, i) => `${d.year}-${String(i + 1).padStart(2, "0")}`);
  const by = new Map(d.months.map((m) => [m.month, m]));
  const max = Math.max(1, ...d.months.map((m) => m.net));
  // Round the top of the scale to a tidy number so the gridlines read well.
  const room = max * 1.12, mag = 10 ** Math.floor(Math.log10(room)); const top = Math.ceil(room / (mag / 2)) * (mag / 2);
  const ticks = [top, top / 2, 0];
  const best = d.months.reduce<M | null>((b, m) => (m.net > (b?.net ?? 0) ? m : b), null);
  const h = hover ? by.get(hover) : null;
  return (
    <div className="ll-chart">
      <div className="ll-chart-plot">
        {ticks.map((t) => <div key={t} className="ll-grid" style={{ bottom: `${(t / top) * 100}%` }}><span>{compact(t, c)}</span></div>)}
        <div className="ll-bars">
          {all.map((m) => {
            const x = by.get(m); const pct = x ? (x.net / top) * 100 : 0;
            return (
              <button key={m} type="button" className={`ll-bar${x ? "" : " future"}${hover === m ? " on" : ""}`} disabled={!x}
                onMouseEnter={() => setHover(m)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(m)} onBlur={() => setHover(null)} onClick={() => setHover(hover === m ? null : m)}
                aria-label={x ? `${monthLabel(m)}: your share ${cash(x.net, c)} from ${x.stays} stays` : `${monthLabel(m)}: still to come`}>
                {x && best?.month === m && x.net > 0 && <em className="ll-bar-lbl">{whole(x.net, c)}</em>}
                <span className="ll-bar-fill" style={{ height: `${x && x.net > 0 ? Math.max(pct, 1.5) : 0}%` }} />
              </button>
            );
          })}
        </div>
        {h && <div className="ll-tip" role="status" style={{ left: `${((all.indexOf(hover!) + 0.5) / 12) * 100}%` }}>
          <b>{monthLabel(h.month)}{h.month === d.current ? " so far" : ""}</b>
          <span>Your share <b>{cash(h.net, c)}</b></span><span>Guests paid {cash(h.gross, c)}</span><span>{h.stays} stay{h.stays === 1 ? "" : "s"} · {h.nights} night{h.nights === 1 ? "" : "s"}</span>
        </div>}
      </div>
      <div className="ll-months" aria-hidden="true">{all.map((m) => <span key={m} className={m === d.current ? "now" : ""}>{short(m)[0]}<i>{short(m).slice(1)}</i></span>)}</div>
    </div>
  );
}
