"use client";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";
import { alertBox, confirmBox, promptBox } from "@/lib/dialog";

type Month = { month: string; start: string; end: string; revenue: number; cleaning: number; expenses: number; net: number; stays: number; upcoming: boolean };
type Stay = { id: string; listing: string; guest: string; channel: string; check_in: string; check_out: string; nights: number;
  paid: number; fee: number; feePct: number; payoutSet: boolean;
  revenue: number; estimated: boolean; cleaning: number; net: number; upcoming: boolean; parts: Part[] };
type Part = { month: string; nights: number; paid: number; fee: number; revenue: number; cleaning: number; net: number; first: boolean; last: boolean };
type Cost = { id: string; source: "manual" | "bill" | "maintenance"; category: string; label: string; amount: number; date: string; month: string; repeat: boolean; upcoming: boolean };
type Home = { id: string; name: string; city: string; listings: number; clean: number; cleanIsDefault: boolean;
  revenue: number; cleaning: number; expenses: number; net: number; stays: number; nights: number; estimated: number; months: Month[]; list: Stay[]; costs: Cost[]; paid: number; fees: number;
  rentDay: number; rentDaySource: "set" | "auto" | "none" };
type Data = { from: string; to: string; today: string; months: string[]; homes: Home[]; categories: string[]; fees: Record<string, number>;
  total: { paid: number; fees: number; revenue: number; cleaning: number; expenses: number; net: number; stays: number } };

const gbp = (n: number) => `${n < 0 ? "−" : ""}£${Math.abs(Math.round(n)).toLocaleString("en-GB")}`;
const gbp2 = (n: number) => `${n < 0 ? "−" : ""}£${Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const mon = (m: string, long = false) => new Date(m + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: long ? "long" : "short", ...(long ? { year: "numeric" } : {}), timeZone: "UTC" });
const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const ord = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
const lastDay = (end: string) => { const d = new Date(end + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
/** "4 Dec – 3 Jan" for a rent month; "December 2026" for a calendar month. */
const span = (m: { month: string; start: string; end: string }, long = false) => (m.start.endsWith("-01") ? mon(m.month, long) : `${day(m.start)} – ${day(lastDay(m.end))}`);
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const shift = (m: string, n: number) => { const d = new Date(m + "-01T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const thisMonth = () => todayIso().slice(0, 7);
const SITE: Record<string, string> = { airbnb: "Airbnb", booking: "Booking.com", vrbo: "Vrbo", direct: "Direct", expedia: "Expedia", manual: "Added by you" };
const SOURCE: Record<Cost["source"], [string, string]> = { manual: ["Added by you", ""], bill: ["From Bills", "/bills"], maintenance: ["From Maintenance", "/staff"] };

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
  // The month we're in for every home, whichever period is picked above. It starts a month back because a home whose
  // rent is due on the 20th is still in its "20 Nov – 19 Dec" month on 14 December.
  const [now, setNow] = useState<Data | null>(null);
  const [month, setMonth] = useState(thisMonth);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    const [from, to] = RANGES.find((r) => r.key === range)!.range();
    setErr("");
    api<Data>(`/api/finance?from=${from}&to=${to}`).then(setData).catch((e) => setErr(e.message));
    api<Data>(`/api/finance?from=${shift(month, -1)}&to=${month}`).then(setNow).catch(() => setNow(null));
  }, [range, month]);
  useEffect(() => { load(); }, [load]);
  // If the page is left open into a new month, move on to it when the host comes back.
  useEffect(() => {
    const check = () => { if (document.visibilityState === "visible" && thisMonth() !== month) setMonth(thisMonth()); };
    addEventListener("focus", check); document.addEventListener("visibilitychange", check);
    return () => { removeEventListener("focus", check); document.removeEventListener("visibilitychange", check); };
  }, [month]);
  // Which home is open (?home=id), so the browser's back button returns to all homes.
  const [homeId, setHomeId] = useState<string | null>(null);
  useEffect(() => {
    const read = () => setHomeId(new URLSearchParams(location.search).get("home"));
    read(); addEventListener("popstate", read);
    return () => removeEventListener("popstate", read);
  }, []);
  const go = (id: string | null) => {
    const u = new URL(location.href);
    if (id) u.searchParams.set("home", id); else u.searchParams.delete("home");
    history.pushState(null, "", u); setHomeId(id); scrollTo({ top: 0 });
  };
  const openHome = data?.homes.find((h) => h.id === homeId) ?? null;

  return <>
    <header className="fin-head">
      <div>
        <h1>Finance</h1>
        <p className="muted">What each home earns from the stays Best Bookings keeps, less turnover cleaning and its expenses.</p>
      </div>
      <div className="fin-tabs" role="tablist" aria-label="Period">
        {RANGES.map((r) => <button key={r.key} role="tab" aria-selected={range === r.key} onClick={() => setRange(r.key)}>{r.label}</button>)}
      </div>
    </header>
    {err && <p className="callout">{err}</p>}
    {!data && !err && <p className="muted">Working out your numbers…</p>}
    {data && (data.homes.length === 0
      ? <section className="fin-empty"><h2>No homes yet</h2><p className="muted">Finance uses the homes you set up in Best Bookings. Group each home&apos;s listings there and its revenue appears here.</p><Link className="btn primary" href="/best-bookings">Go to Best Bookings</Link></section>
      : openHome
        ? <>
          <button className="fin-back" onClick={() => go(null)}>← All homes</button>
          <HomeCard key={openHome.id} h={openHome} categories={data.categories} onSaved={load} />
        </>
        : <>
          <Fees fees={data.fees} onSaved={load} />
          <Summary d={data} now={now} label={RANGES.find((r) => r.key === range)!.label} onOpen={go} />
        </>)}
  </>;
}

function Figs({ r, small, sub }: { r: { revenue: number; cleaning: number; expenses: number; net: number }; small?: boolean; sub?: { revenue?: string; cleaning?: string; expenses?: string; net?: string } }) {
  return <div className={`fin-figs${small ? " small" : ""}`}>
    <div><span>Your payout</span><b>{gbp(r.revenue)}</b>{sub?.revenue && <small>{sub.revenue}</small>}</div>
    <div><span>Cleaning</span><b>{gbp(-r.cleaning)}</b>{sub?.cleaning && <small>{sub.cleaning}</small>}</div>
    <div><span>Expenses</span><b>{gbp(-r.expenses)}</b>{sub?.expenses && <small>{sub.expenses}</small>}</div>
    <div className={`net${r.net < 0 ? " loss" : ""}`}><span>{r.net < 0 ? "Loss" : "Profit"}</span><b>{gbp(r.net)}</b>{sub?.net && <small>{sub.net}</small>}</div>
  </div>;
}

function Summary({ d, now, label, onOpen }: { d: Data; now: Data | null; label: string; onOpen: (id: string) => void }) {
  const today = now?.today ?? d.today;
  const inMonth = (h: Home) => h.months.find((m) => m.start <= today && today < m.end) ?? null;
  // Each home's month we're in now (its rent month, or the calendar month), from the separate "now" figures.
  const cur = new Map((now?.homes ?? d.homes).map((h) => [h.id, inMonth(h)]));
  const curTotal = [...cur.values()].reduce((a, m) => a + (m?.net ?? 0), 0);
  return <section className="fin-sum">
    <Figs r={d.total} sub={{ revenue: `Guests paid ${gbp(d.total.paid)} · site fees ${gbp(-d.total.fees)}`, cleaning: plural(d.total.stays, "stay"), net: plural(d.homes.length, "home") }} />
    <h2 className="fin-tiles-h">Your homes this month <span className="muted small">{now ? <>{curTotal < 0 ? "Loss" : "Profit"} so far across all homes: <b className={curTotal < 0 ? "loss" : ""}>{gbp(curTotal)}</b> · </> : null}Tap a home to see its months, guests and expenses</span></h2>
    <div className="fin-tiles">
      {d.homes.map((h) => {
        const m = cur.get(h.id) ?? null;
        const peak = Math.max(1, ...h.months.map((x) => Math.abs(x.net)));
        const head = m ?? h;
        return <button key={h.id} className={`fin-tile${head.net < 0 ? " loss" : ""}`} onClick={() => onOpen(h.id)}>
          <span className="fin-tile-name">{h.name}</span>
          <span className="fin-tile-meta">{[h.city, plural(h.listings, "listing"), `rent day ${h.rentDay > 1 ? ord(h.rentDay) : "1st"}`].filter(Boolean).join(" · ")}</span>
          <span className="fin-tile-net"><small>{head.net < 0 ? "Loss" : "Profit"}{m ? ` · ${span(m)}${m.upcoming ? " so far" : ""}` : ` · ${label.toLowerCase()}`}</small><b>{gbp(head.net)}</b></span>
          <span className="fin-tile-spark" aria-hidden="true">
            {h.months.map((x) => <i key={x.month} className={`${x.net < 0 ? "neg" : "pos"}${x.upcoming ? " ahead" : ""}`} style={{ height: `${Math.max(4, (Math.abs(x.net) / peak) * 100)}%` }} />)}
          </span>
          <span className="fin-tile-rows">
            <span>Payout <em>{gbp(head.revenue)}</em></span>
            <span>Cleaning <em>{gbp(-head.cleaning)}</em></span>
            <span>Expenses <em>{gbp(-head.expenses)}</em></span>
          </span>
          {m && <span className="fin-tile-now">{label}: <b className={h.net < 0 ? "loss" : ""}>{gbp(h.net)}</b> {h.net < 0 ? "loss" : "profit"}</span>}
          <span className="fin-tile-go">Open →</span>
        </button>;
      })}
    </div>
  </section>;
}

function Legend({ upcoming }: { upcoming?: boolean }) {
  return <div className="fin-legend">
    <span><i className="n" />Profit</span>
    <span><i className="c" />Cleaning</span>
    <span><i className="x" />Expenses</span>
    {upcoming && <span><i className="u" />Booked ahead</span>}
  </div>;
}

function HomeCard({ h, categories, onSaved }: { h: Home; categories: string[]; onSaved: () => void }) {
  const [tab, setTab] = useState<"overview" | "expenses">("overview");
  const [edit, setEdit] = useState(false);
  const [clean, setClean] = useState(String(h.clean));
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try { await api(`/api/best-bookings/groups/${h.id}`, { method: "PATCH", body: { changeover: clean } }); setEdit(false); onSaved(); }
    catch (e) { await alertBox((e as Error).message); }
    finally { setBusy(false); }
  }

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
    <RentDay h={h} onSaved={onSaved} />
    <Figs r={h} small sub={{ revenue: h.fees ? `Guests paid ${gbp(h.paid)} · fees ${gbp(-h.fees)}` : undefined, cleaning: `${Math.round(h.cleaning / Math.max(1, h.clean))} × £${h.clean}`, expenses: h.costs.length ? plural(h.costs.length, "item") : "None yet" }} />
    <div className="fin-htabs" role="tablist" aria-label={`${h.name} sections`}>
      <button role="tab" aria-selected={tab === "overview"} onClick={() => setTab("overview")}>Overview</button>
      <button role="tab" aria-selected={tab === "expenses"} onClick={() => setTab("expenses")}>Expenses <em>{gbp(h.expenses)}</em></button>
    </div>
    {tab === "overview" ? <Overview h={h} onSaved={onSaved} /> : <Expenses h={h} categories={categories} onSaved={onSaved} />}
  </section>;
}

function Overview({ h, onSaved }: { h: Home; onSaved: () => void }) {
  async function payout(x: Stay) {
    const site = SITE[x.channel] ?? x.channel;
    const v = await promptBox(`Type what ${site} paid you for ${x.guest}'s stay, from your payout report. Leave it empty to work it out from the ${x.feePct}% fee again.`,
      x.payoutSet ? String(x.revenue) : "", { title: "What you were paid", ok: "Save" });
    if (v === null) return;
    try { await api(`/api/finance/stays/${x.id}`, { method: "PATCH", body: { payout: v.trim() === "" ? null : v } }); onSaved(); }
    catch (e) { await alertBox((e as Error).message); }
  }
  const [hover, setHover] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [byMonth, setByMonth] = useState(true);
  const nowIso = todayIso();
  const [sel, setSel] = useState<string | null>(() => (h.months.find((x) => x.start <= nowIso && nowIso < x.end) ?? [...h.months].reverse().find((x) => x.stays))?.month ?? null);
  const nice = useMemo(() => niceMax(Math.max(1, ...h.months.map((m) => Math.max(m.revenue, m.cleaning + m.expenses)))), [h.months]);
  const hasAhead = h.months.some((m) => m.upcoming && m.stays);
  const m = hover === null ? null : h.months[hover];
  const selM = h.months.find((x) => x.month === sel) ?? null;
  // When the rent day changes the months move, so open the one we're in now again.
  const [dayWas, setDayWas] = useState(h.rentDay);
  if (dayWas !== h.rentDay) { setDayWas(h.rentDay); setSel((h.months.find((x) => x.start <= nowIso && nowIso < x.end) ?? null)?.month ?? null); }
  return <>
    <div className="fin-chart" onMouseLeave={() => setHover(null)}>
      <div className="fin-y" aria-hidden="true"><span style={{ bottom: "100%" }}>{gbp(nice)}</span><span style={{ bottom: "50%" }}>{gbp(nice / 2)}</span><span style={{ bottom: 0 }}>£0</span></div>
      <div className="fin-plot" role="img" aria-label={`${h.name}: revenue by month, ${gbp(h.revenue)} in total, ${gbp(h.net)} profit`}>
        <i className="fin-grid" style={{ bottom: "100%" }} /><i className="fin-grid" style={{ bottom: "50%" }} />
        {h.months.map((x, i) => {
          const profit = Math.max(0, x.net), height = Math.max(x.revenue, x.cleaning + x.expenses);
          return <button key={x.month} className={`fin-col${x.upcoming ? " ahead" : ""}${hover === i ? " on" : ""}${x.net < 0 ? " loss" : ""}`}
            onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onClick={() => setHover(i)}
            aria-label={`${span(x, true)}: ${gbp(x.revenue)} revenue, ${gbp(-x.cleaning)} cleaning, ${gbp(-x.expenses)} expenses, ${gbp(x.net)} ${x.net < 0 ? "loss" : "profit"}`}>
            <span className="fin-stack" style={{ height: `${(height / nice) * 100}%` }}>
              {x.expenses > 0 && <i className="x" style={{ flexGrow: x.expenses }} />}
              {x.cleaning > 0 && <i className="c" style={{ flexGrow: x.cleaning }} />}
              {profit > 0 && <i className="n" style={{ flexGrow: profit }} />}
            </span>
            {x.net < 0 && x.revenue > 0 && <i className="fin-rev" style={{ bottom: `calc(${(x.revenue / nice) * 100}% + 0px)` }} aria-hidden="true" />}
            <small>{mon(x.month)}</small>
          </button>;
        })}
        {m && <div className={`fin-tip${hover! > h.months.length / 2 ? " left" : ""}`} style={{ left: `${((hover! + .5) / h.months.length) * 100}%` }}>
          <b>{span(m, true)}{m.upcoming ? " · booked ahead" : ""}</b>
          <span>Revenue <em>{gbp(m.revenue)}</em></span>
          <span>Cleaning <em>{gbp(-m.cleaning)}</em></span>
          <span>Expenses <em>{gbp(-m.expenses)}</em></span>
          <span className="net">{m.net < 0 ? "Loss" : "Profit"} <em>{gbp(m.net)}</em></span>
          <small>{plural(m.stays, "stay")}</small>
        </div>}
      </div>
    </div>
    <Legend upcoming={hasAhead} />
    {h.months.some((x) => x.net < 0 && x.revenue > 0) && <p className="muted small fin-note">In months that made a loss, the line across the bar shows where revenue reached.</p>}
    {h.estimated > 0 && <p className="muted small fin-note">{plural(h.estimated, "stay")} had no price from the booking site, so {h.estimated === 1 ? "its" : "their"} revenue is estimated from this home&apos;s average nightly rate (marked ~).</p>}

    <button className="fin-more" aria-expanded={byMonth} onClick={() => setByMonth(!byMonth)}>{byMonth ? "Hide" : "Show"} {(h.rentDay > 1 && h.rentDay < 28) ? "rent month by rent month" : "month by month"}</button>
    {byMonth && <p className="muted small fin-note">Tap a month to see every guest, the empty nights, the costs and how the profit is worked out.</p>}
    {byMonth && <div className="fin-table-wrap"><table className="fin-table fin-months">
      <thead><tr><th>{(h.rentDay > 1 && h.rentDay < 28) ? `Rent month (${ord(h.rentDay)} – ${ord(h.rentDay)})` : "Month"}</th><th className="r">Stays</th><th className="r">Revenue</th><th className="r">Cleaning</th><th className="r">Expenses</th><th className="r">Profit</th></tr></thead>
      <tbody>{[...h.months].reverse().map((x) => <Fragment key={x.month}>
        <tr className={`fin-mrow${x.upcoming ? " ahead" : ""}${sel === x.month ? " sel" : ""}`} onClick={() => { setSel(sel === x.month ? null : x.month); if (sel !== x.month) setTimeout(() => document.getElementById(`st-${h.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); }}>
          <td><button className="fin-mbtn" aria-expanded={sel === x.month}><b>{span(x)}</b><span aria-hidden="true">{sel === x.month ? "▴" : "▾"}</span></button>{x.upcoming && <small>booked so far</small>}</td>
          <td className="r">{x.stays}</td>
          <td className="r">{gbp(x.revenue)}</td>
          <td className="r">{gbp(-x.cleaning)}</td>
          <td className="r">{gbp(-x.expenses)}</td>
          <td className={`r${x.net < 0 ? " loss" : ""}`}><b>{gbp(x.net)}</b></td>
        </tr>
      </Fragment>)}</tbody>
      <tfoot><tr><td><b>Total</b></td><td className="r">{h.stays}</td><td className="r">{gbp(h.revenue)}</td><td className="r">{gbp(-h.cleaning)}</td><td className="r">{gbp(-h.expenses)}</td><td className={`r${h.net < 0 ? " loss" : ""}`}><b>{gbp(h.net)}</b></td></tr></tfoot>
    </table></div>}
    {byMonth && selM && <div id={`st-${h.id}`} className="fin-st-anchor"><Statement h={h} m={selM} onPayout={payout} onClose={() => setSel(null)} onSaved={onSaved} /></div>}
    <button className="fin-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide" : "Show"} the {plural(h.list.length, "stay")}</button>
    {open && <div className="fin-table-wrap"><table className="fin-table">
      <thead><tr><th>Stay</th><th>Listing</th><th className="r">Guest paid</th><th className="r">Site fee</th><th className="r">You got</th><th className="r">Cleaning</th><th className="r">After cleaning</th></tr></thead>
      <tbody>{h.list.map((x) => <tr key={x.id} className={x.upcoming ? "ahead" : ""}>
        <td><b>{x.guest}</b><small>{day(x.check_in)} – {day(x.check_out)} · {plural(x.nights, "night")} · {SITE[x.channel] ?? x.channel}{x.upcoming ? " · upcoming" : ""}</small></td>
        <td>{x.listing}</td>
        <td className="r">{x.estimated ? "~" : ""}{gbp2(x.paid)}</td>
        <td className="r">{x.fee > 0 ? gbp2(-x.fee) : "–"}{!x.payoutSet && x.feePct > 0 && <small>{x.feePct}%</small>}</td>
        <td className="r"><button className="fin-payout" onClick={() => payout(x)} title="Type the real payout">{gbp2(x.revenue)}{x.payoutSet ? " ✓" : ""}</button></td>
        <td className="r">{gbp(-x.cleaning)}</td>
        <td className="r"><b>{gbp2(x.net)}</b></td>
      </tr>)}</tbody>
    </table></div>}
  </>;
}

const addDay = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
/** "4–6 Sept", or "29 Sept – 4 Oct" across a month end. */
const dr = (a: string, b: string) => { const [x, y] = [day(a), day(b)]; const [xd, xm] = x.split(" "), [yd, ym] = y.split(" "); return xm === ym ? `${xd}–${yd} ${ym}` : `${x} – ${y}`; };
const nightsBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);

type Line = { kind: "stay"; s: Stay; p: Part; from: string; to: string } | { kind: "gap"; from: string; to: string; nights: number };

/** One rent month laid out like a spreadsheet: every guest in date order, the empty nights between them,
 *  the costs, then the sum step by step, so the host can check it against their own figures. */
function Statement({ h, m, onPayout, onClose, onSaved }: { h: Home; m: Month; onPayout: (x: Stay) => void; onClose: () => void; onSaved: () => void }) {
  const [dayBusy, setDayBusy] = useState(false);
  async function setDay(v: string) {
    if (!v) return;
    setDayBusy(true);
    try { await api(`/api/finance/homes/${h.id}`, { method: "PATCH", body: { rentDay: v } }); onSaved(); }
    catch (e) { await alertBox((e as Error).message); }
    finally { setDayBusy(false); }
  }
  // Each stay's share of this rent month: a stay over the rent day is split by nights, the clean goes with its last night.
  const here = h.list.map((s) => ({ s, p: s.parts.find((q) => q.month === m.month) })).filter((x): x is { s: Stay; p: Part } => !!x.p)
    .sort((a, b) => a.s.check_in.localeCompare(b.s.check_in));
  const costs = h.costs.filter((c) => c.month === m.month).sort((a, b) => a.date.localeCompare(b.date) || (a.source === "manual" ? 1 : 0) - (b.source === "manual" ? 1 : 0));
  // The same cost twice in one month (typed in twice, or typed in and also in Bills): flag every copy after the first.
  const seen = new Set<string>(), twice = new Set<string>();
  for (const c of costs) { const k = `${/rent/i.test(c.category) ? "rent" : c.category.trim().toLowerCase()}|${c.amount.toFixed(2)}`; if (seen.has(k)) twice.add(c.id); seen.add(k); }
  const removeDup = async (c: Cost) => {
    const ok = await confirmBox(c.repeat ? `Remove this copy of ${c.category} (${gbp2(c.amount)})? It's a monthly cost, so this copy goes from every month. The other copy stays.` : `Remove this copy of ${c.category} (${gbp2(c.amount)})? The other copy stays.`, { ok: "Remove", danger: true });
    if (!ok) return;
    try { await api(`/api/finance/expenses/${c.id}`, { method: "DELETE" }); onSaved(); } catch (e) { await alertBox((e as Error).message); }
  };
  const lines: Line[] = [];
  let cur = m.start, booked = 0;
  const total = nightsBetween(m.start, m.end);
  for (const x of here) {
    const a = x.s.check_in < m.start ? m.start : x.s.check_in;
    const b = x.s.check_out > m.end ? m.end : x.s.check_out;
    if (a > cur) lines.push({ kind: "gap", from: cur, to: a, nights: nightsBetween(cur, a) });
    booked += x.p.nights;
    lines.push({ kind: "stay", s: x.s, p: x.p, from: a, to: b });
    if (b > cur) cur = b;
  }
  if (cur < m.end) lines.push({ kind: "gap", from: cur, to: m.end, nights: nightsBetween(cur, m.end) });
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const paid = r2(here.reduce((t, x) => t + x.p.paid, 0)), fees = r2(here.reduce((t, x) => t + Math.max(0, x.p.fee), 0));
  const payout = r2(here.reduce((t, x) => t + x.p.revenue, 0));
  const cleans = here.filter((x) => x.p.cleaning > 0).length;
  const rent = costs.filter((c) => c.category === "Rent to landlord"), other = costs.filter((c) => c.category !== "Rent to landlord");
  const sum = (l: Cost[]) => l.reduce((t, c) => t + c.amount, 0);
  const empty = total - booked;
  // Worked out to the penny here, so each step on screen adds up exactly.
  const cleaning = r2(here.reduce((t, x) => t + x.p.cleaning, 0)), net = r2(payout - cleaning - sum(costs));
  const splitNote = (x: { s: Stay; p: Part }) => x.p.nights === x.s.nights ? "" : !x.p.first ? `last ${x.p.nights} of ${x.s.nights} nights, the rest in the month before` : `first ${x.p.nights} of ${x.s.nights} nights, the rest in the next month`;

  function csv() {
    const q = (v: string | number) => typeof v === "number" ? String(r2(v)) : `"${v.replace(/"/g, '""')}"`;
    const rows: (string | number)[][] = [["Dates", "Guest", "Site", "Nights", "Guest paid", "Site fee", "You got", "Cleaning", "After cleaning"]];
    for (const l of lines) {
      if (l.kind === "gap") rows.push([`${day(l.from)} – ${day(l.to)}`, "No booking", "", l.nights, "", "", "", "", ""]);
      else rows.push([`${day(l.from)} – ${day(l.to)}`, l.p.nights === l.s.nights ? l.s.guest : `${l.s.guest} (${l.p.nights} of ${l.s.nights} nights)`, SITE[l.s.channel] ?? l.s.channel, l.p.nights, l.p.paid, -Math.max(0, l.p.fee), l.p.revenue, -l.p.cleaning, l.p.net]);
    }
    rows.push([]);
    for (const c of costs) rows.push([day(c.date), c.label || c.category, c.category, "", "", "", "", "", -c.amount]);
    rows.push([], ["Guests paid", "", "", "", paid], ["Booking site fees", "", "", "", -fees], ["Your payout", "", "", "", payout],
      [`Cleaning (${cleans} × £${h.clean})`, "", "", "", -cleaning], ["Rent", "", "", "", -sum(rent)], ["Bills & other costs", "", "", "", -sum(other)],
      [net < 0 ? "Loss" : "Profit", "", "", "", net], ["Nights booked", "", "", "", `${booked} of ${total}`]);
    const blob = new Blob([rows.map((r) => r.map(q).join(",")).join("\n")], { type: "text/csv" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = `${h.name} ${m.start} to ${lastDay(m.end)}.csv`.replace(/[^\w .-]+/g, ""); a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  return <div className="fin-st">
    <div className="fin-st-head">
      <div><h4>{h.name} · {span(m, true)}</h4>
        <p className="muted small">{booked} of {total} nights booked ({total ? Math.round((booked / total) * 100) : 0}%){empty > 0 ? ` · ${plural(empty, "empty night")}` : ""}{booked ? ` · ${gbp(payout / booked)} a night to you on average` : ""}</p></div>
      <div className="fin-st-acts"><button className="fin-link" onClick={csv}>Download as spreadsheet</button><button className="fin-link" onClick={onClose}>Close</button></div>
    </div>
    <div className={`fin-st-day${h.rentDaySource === "set" || h.rentDay > 1 ? " ok" : ""}`}>
      {h.rentDaySource === "none" && <p><b>This month runs 1st to 1st,</b> so stays are split at midnight on the 1st. If rent for {h.name} is due on another day, pick it and every month (and every split stay) will run from that day instead.</p>}
      <label>Rent for {h.name} is paid on the <select value={h.rentDaySource === "none" ? "" : String(h.rentDay)} disabled={dayBusy} onChange={(e) => setDay(e.target.value)}>
        {h.rentDaySource === "none" && <option value="">Choose a day…</option>}
        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{ord(d)}{d > 28 ? " (or the last day)" : ""}</option>)}
      </select>{h.rentDaySource !== "none" && (h.rentDay >= 28 ? <> of each month. Rent at the end of the month counts in that month, so months run 1st to the last day.</> : <> of each month, so this month runs {span(m, true)}.</>)}</label>
    </div>

    <div className="fin-st-wrap"><table className="fin-led">
      <thead><tr><th>Dates</th><th>Guest</th><th className="r">Nights</th><th className="r hide-s">Guest paid</th><th className="r hide-s">Site fee</th><th className="r">You got</th><th className="r hide-s">Cleaning</th><th className="r">Profit</th></tr></thead>
      <tbody>
        {lines.length === 0 && <tr><td colSpan={8} className="muted">No stays this month.</td></tr>}
        {lines.map((l, i) => l.kind === "gap"
          ? <tr key={`g${i}`} className="gap"><td>{dr(l.from, l.to)}</td><td colSpan={1}>No booking</td><td className="r">{l.nights}</td><td colSpan={5} className="r muted">{m.upcoming && l.to > todayIso() ? "Still open" : "Empty"}</td></tr>
          : <tr key={l.s.id} className={`${l.s.upcoming ? "ahead" : ""}${l.p.nights !== l.s.nights ? " fin-sp" : ""}`}>
              <td>{dr(l.from, l.to)}</td>
              <td><b>{l.s.guest}</b><small>{SITE[l.s.channel] ?? l.s.channel}{l.s.listing && <span className="fin-lst"> · {l.s.listing}</span>}{l.s.upcoming ? " · upcoming" : ""}</small>
                {l.p.nights !== l.s.nights && <small className="fin-split">Stay {dr(l.s.check_in, l.s.check_out)} · {splitNote(l)}</small>}</td>
              <td className="r">{l.p.nights}</td>
              <td className="r hide-s">{l.s.estimated ? "~" : ""}{gbp2(l.p.paid)}</td>
              <td className="r hide-s">{l.p.fee > 0 ? gbp2(-l.p.fee) : "–"}{!l.s.payoutSet && l.s.feePct > 0 && <small>{l.s.feePct}%</small>}</td>
              <td className="r"><button className="fin-payout" onClick={() => onPayout(l.s)} title={l.p.nights !== l.s.nights ? `Whole stay: ${gbp2(l.s.revenue)}. Tap to type the real payout` : "Type the real payout"}>{gbp2(l.p.revenue)}{l.s.payoutSet ? " ✓" : ""}</button></td>
              <td className="r hide-s">{l.p.cleaning ? gbp(-l.p.cleaning) : "–"}</td>
              <td className={`r${l.p.net < 0 ? " loss" : ""}`}><b>{gbp2(l.p.net)}</b></td>
            </tr>)}
      </tbody>
    </table></div>

    {costs.length > 0 && <div className="fin-st-wrap"><table className="fin-led costs">
      <thead><tr><th>Date</th><th>Cost</th><th className="r">Amount</th></tr></thead>
      <tbody>{costs.map((c) => <tr key={c.id} className={twice.has(c.id) ? "fin-dup" : undefined}><td>{day(c.date)}</td><td><b>{c.category}</b>{c.label && c.label !== c.category && <small>{c.label}</small>}
        {twice.has(c.id) && <small className="fin-dup-note">Added twice this month{c.source === "manual" ? <> · <button type="button" onClick={() => removeDup(c)}>Remove this copy</button></> : c.source === "bill" ? " · also in Bills: remove one of them" : ""}</small>}</td><td className="r">{gbp2(-c.amount)}</td></tr>)}</tbody>
    </table></div>}

    <div className="fin-work" aria-label="How the profit is worked out">
      <h5>How it&apos;s worked out</h5>
      <dl>
        <dt>Guests paid ({plural(here.length, "stay")}, {plural(booked, "night")})</dt><dd>{gbp2(paid)}</dd>
        <dt>− Booking site fees</dt><dd>{gbp2(-fees)}</dd>
        <dt className="sub">= Your payout</dt><dd className="sub">{gbp2(payout)}</dd>
        <dt>− Cleaning ({cleans} × £{h.clean})</dt><dd>{gbp2(-cleaning)}</dd>
        <dt>− Rent{rent.length ? ` (due ${rent.map((c) => day(c.date)).join(", ")})` : ""}</dt><dd>{rent.length ? gbp2(-sum(rent)) : "None added"}</dd>
        <dt>− Bills &amp; other costs{other.length ? ` (${other.length})` : ""}</dt><dd>{gbp2(-sum(other))}</dd>
        <dt className={`tot${net < 0 ? " loss" : ""}`}>= {net < 0 ? "Loss" : "Profit"}{m.upcoming ? " so far" : ""}</dt><dd className={`tot${net < 0 ? " loss" : ""}`}>{gbp2(net)}</dd>
      </dl>
      <p className="muted small">A stay that runs over the {ord(h.rentDay)} is split by nights between the two rent months, and its clean counts in the month the guest leaves. &quot;You got&quot; is the guest&apos;s total minus the site&apos;s fee; tap it to type your exact payout (✓). ~ means the price was estimated.</p>
    </div>
  </div>;
}

/** What each booking site keeps from what guests pay, so revenue is what reaches the host. */
function Fees({ fees, onSaved }: { fees: Record<string, number>; onSaved: () => void }) {
  const SITES: [string, string][] = [["airbnb", "Airbnb"], ["booking", "Booking.com"], ["vrbo", "Vrbo"], ["expedia", "Expedia"], ["direct", "Direct bookings"], ["other", "Other sites"]];
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await api("/api/finance/fees", { method: "PUT", body: v }); setEdit(false); onSaved(); }
    catch (e) { await alertBox((e as Error).message); }
    finally { setBusy(false); }
  }
  if (!edit) return <p className="fin-fees">
    <span>Revenue is what you&apos;re paid, after each site&apos;s cut:</span>{" "}
    {SITES.filter(([k]) => k !== "other").map(([k, n]) => <b key={k}>{n} {fees[k] ?? 0}%</b>)}
    <button className="fin-link" onClick={() => { setV(Object.fromEntries(SITES.map(([k]) => [k, String(fees[k] ?? 0)]))); setEdit(true); }}>Change</button>
  </p>;
  return <form className="fin-form fin-feeform" onSubmit={(e) => { e.preventDefault(); save(); }}>
    <h3>What each booking site keeps</h3>
    <p className="muted small">The share of what the guest paid that the site takes before paying you. Airbnb charges hosts who use software like TrustiHost 15.5%; if Airbnb adds VAT to its fee on your payouts, use 18.6%. For an exact figure on any stay, tap its &quot;You got&quot; amount and type what you were paid.</p>
    <div className="fin-form-grid">
      {SITES.map(([k, n]) => <label key={k}>{n}<span className="fin-money"><input inputMode="decimal" value={v[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} />%</span></label>)}
    </div>
    <div className="fin-form-acts">
      <button className="btn primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      <button type="button" className="btn" onClick={() => setEdit(false)}>Cancel</button>
    </div>
  </form>;
}

/** Which day each home's month runs from: the day rent is due (worked out from its rent, or chosen), or the 1st. */
function RentDay({ h, onSaved }: { h: Home; onSaved: () => void }) {
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  async function choose(v: string) {
    setBusy(true);
    try { await api(`/api/finance/homes/${h.id}`, { method: "PATCH", body: { rentDay: v === "auto" ? null : Number(v) } }); setEdit(false); onSaved(); }
    catch (e) { await alertBox((e as Error).message); }
    finally { setBusy(false); }
  }
  const text = h.rentDay > 1
    ? <>Each month runs from the <b>{ord(h.rentDay)} to the {ord(h.rentDay)}</b>{h.rentDaySource === "auto" ? ", when rent is due" : ""}, so profit lines up with paying rent.</>
    : h.rentDaySource === "none" ? <>Months run 1st to 1st. Add your rent under Expenses (every month, on the day it&apos;s due) and each month will run from rent day to rent day.</>
    : <>Each month runs from the <b>1st</b>.</>;
  return <div className="fin-rentday">
    {edit ? <label>Work out each month from
      <select defaultValue={h.rentDaySource === "set" ? String(h.rentDay) : "auto"} disabled={busy} onChange={(e) => choose(e.target.value)} autoFocus>
        <option value="auto">The day rent is due (automatic)</option>
        <option value="1">The 1st (calendar months)</option>
        {Array.from({ length: 30 }, (_, i) => i + 2).map((d) => <option key={d} value={d}>The {ord(d)} of each month{d > 28 ? " (or the last day)" : ""}</option>)}
      </select>
      <button type="button" className="btn small" onClick={() => setEdit(false)}>Cancel</button>
    </label> : <p>{text} <button className="fin-link" onClick={() => setEdit(true)}>Change</button></p>}
  </div>;
}

type Form = { id: string | null; category: string; note: string; amount: string; date: string; repeat: "once" | "monthly"; ends: string };
const blank = (): Form => ({ id: null, category: "Maintenance", note: "", amount: "", date: todayIso(), repeat: "once", ends: "" });

function Expenses({ h, categories, onSaved }: { h: Home; categories: string[]; onSaved: () => void }) {
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const byCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of h.costs) m.set(c.category, (m.get(c.category) ?? 0) + c.amount);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [h.costs]);
  const top = Math.max(1, ...byCat.map((x) => x[1]));
  // A monthly cost (rent, a bill) is one line with its months added up, not a line per month.
  const rows = useMemo(() => {
    const m = new Map<string, { c: Cost; n: number; total: number; first: string; last: string; ahead: number }>();
    for (const c of h.costs) {
      const k = c.source === "bill" ? c.id.replace(/-\d{4}-\d{2}$/, "") : c.id;
      const r = m.get(k);
      if (!r) m.set(k, { c, n: 1, total: c.amount, first: c.date, last: c.date, ahead: c.upcoming ? 1 : 0 });
      else { r.n++; r.total += c.amount; if (c.date < r.first) r.first = c.date; if (c.date > r.last) { r.last = c.date; r.c = c; } if (c.upcoming) r.ahead++; }
    }
    return [...m.values()].sort((a, b) => b.last.localeCompare(a.last));
  }, [h.costs]);
  const set = (k: keyof Form, v: string) => setForm((f) => (f ? { ...f, [k]: v } : f));

  async function openEdit(c: Cost) {
    try {
      const e = await api<{ category: string; note: string; amount: string; spent_on: string; repeat: string; ends_on: string | null }>(`/api/finance/expenses/${c.id}`);
      setForm({ id: c.id, category: e.category, note: e.note, amount: String(Number(e.amount)), date: e.spent_on, repeat: e.repeat === "monthly" ? "monthly" : "once", ends: e.ends_on ?? "" });
    } catch (err) { await alertBox((err as Error).message); }
  }
  async function save() {
    if (!form) return;
    setBusy(true);
    try {
      const body = { homeId: h.id, category: form.category, note: form.note, amount: form.amount, date: form.date, repeat: form.repeat, ends: form.repeat === "monthly" && form.ends ? form.ends : null };
      await api(form.id ? `/api/finance/expenses/${form.id}` : "/api/finance/expenses", { method: form.id ? "PATCH" : "POST", body });
      setForm(null); onSaved();
    } catch (e) { await alertBox((e as Error).message); }
    finally { setBusy(false); }
  }
  async function remove(c: Cost) {
    const ok = await confirmBox(c.repeat ? `Delete this monthly expense? It's removed from every month.` : "Delete this expense?",
      { title: `Delete ${c.category}?`, ok: "Delete", danger: true });
    if (!ok) return;
    try { await api(`/api/finance/expenses/${c.id}`, { method: "DELETE" }); onSaved(); } catch (e) { await alertBox((e as Error).message); }
  }

  return <div className="fin-exp">
    <RentBills h={h} onSaved={onSaved} />
    <h3 className="fin-sub">Other costs</h3>
    {byCat.length > 0 && <div className="fin-cats" aria-label="Expenses by type">
      {byCat.map(([c, v]) => <div key={c} className="fin-cat"><span>{c}</span><span className="fin-cat-bar" aria-hidden="true"><i style={{ width: `${(v / top) * 100}%` }} /></span><b>{gbp(v)}</b></div>)}
    </div>}

    {form ? <form className="fin-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <h3>{form.id ? "Change expense" : "Add a cost"}</h3>
      {!form.id && form.repeat === "monthly" && /rent|utilit|council|insurance/i.test(form.category) && <p className="fin-hint">Rent and regular bills are easier in <b>Rent &amp; bills</b> above: they're tracked paid or not and matched to your bank.</p>}
      <div className="fin-form-grid">
        <label>Type<input list={`fin-cats-${h.id}`} value={form.category} onChange={(e) => set("category", e.target.value)} required maxLength={60} />
          <datalist id={`fin-cats-${h.id}`}>{categories.map((c) => <option key={c} value={c} />)}</datalist></label>
        <label>Amount<span className="fin-money">£<input inputMode="decimal" value={form.amount} onChange={(e) => set("amount", e.target.value)} placeholder="850" required /></span></label>
        <label>{form.repeat === "monthly" ? "First month" : "Date"}<input type="date" value={form.date} onChange={(e) => set("date", e.target.value)} required /></label>
        <label className="fin-wide"><span>Note <small>(optional)</small></span><input value={form.note} onChange={(e) => set("note", e.target.value)} maxLength={200} placeholder="e.g. December rent to Mr Patel" /></label>
      </div>
      <div className="fin-repeat" role="radiogroup" aria-label="How often">
        <label><input type="radio" checked={form.repeat === "once"} onChange={() => set("repeat", "once")} /> One-off</label>
        <label><input type="radio" checked={form.repeat === "monthly"} onChange={() => set("repeat", "monthly")} /> Every month</label>
        {form.repeat === "monthly" && <label className="fin-ends">Until <input type="date" value={form.ends} onChange={(e) => set("ends", e.target.value)} /> <small>leave empty to keep going</small></label>}
      </div>
      <div className="fin-form-acts">
        <button className="btn primary" disabled={busy}>{busy ? "Saving…" : form.id ? "Save changes" : "Add expense"}</button>
        <button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button>
      </div>
    </form> : <button className="btn fin-add" onClick={() => setForm(blank())}>+ Add a one-off or other cost</button>}

    {h.costs.length === 0 ? <p className="muted fin-none">No expenses in this period. Add rent, repairs or anything else this home costs. Bills you track in <Link href="/bills">Bills</Link> and repair costs from <Link href="/staff">Maintenance</Link> appear here by themselves.</p>
      : <ul className="fin-costs">
        {rows.map(({ c, n, total, first, last, ahead }) => <li key={c.id}>
          <div>
            <b>{c.category}</b>
            <small>{n > 1 ? `${gbp2(c.amount)} a month · ${plural(n, "month")} (${mon(first.slice(0, 7))}–${mon(last.slice(0, 7))})` : day(c.date)}{ahead ? ` · ${n > 1 ? `${ahead} upcoming` : "upcoming"}` : ""}{c.label && c.label !== c.category ? ` · ${c.label}` : ""}</small>
          </div>
          <span className={`fin-src ${c.source}`}>{SOURCE[c.source][1] ? <Link href={SOURCE[c.source][1]}>{SOURCE[c.source][0]}</Link> : SOURCE[c.source][0]}</span>
          <b className="fin-amt">{gbp2(-total)}</b>
          {c.source === "manual" ? <span className="fin-acts"><button onClick={() => openEdit(c)}>Edit</button><button onClick={() => remove(c)}>Delete</button></span> : <span className="fin-acts" />}
        </li>)}
      </ul>}
  </div>;
}

/** A round number just above the biggest month, so the axis reads £2,000 rather than £1,873. */
function niceMax(n: number) {
  const p = Math.pow(10, Math.floor(Math.log10(n)));
  for (const s of [1, 2, 2.5, 5, 10]) if (s * p >= n) return s * p;
  return 10 * p;
}

/* ---------- Rent & bills: kept in the Bills portal, added and seen from here ---------- */

type HomeBill = { id: string; property_id: string; listing: string; service: string; supplier: string; payer: string; frequency: string;
  amount: number | null; first_due: string | null; due: string | null; status: string; hostPays: boolean };
type BillsData = { listings: { id: string; name: string }[]; bills: HomeBill[]; movable: { id: string; category: string; note: string; amount: number; first: string }[]; services: string[] };
type BillForm = { id: string | null; service: string; supplier: string; amount: string; frequency: string; first_due: string; payer: string; property_id: string };
const WHO = [["Host", "I pay it"], ["Landlord", "The landlord pays"], ["Included in rent", "Included in the rent"]] as const;
const OFTEN: Record<string, string> = { monthly: "a month", quarterly: "a quarter", yearly: "a year", once: "once" };

function RentBills({ h, onSaved }: { h: Home; onSaved: () => void }) {
  const [d, setD] = useState<BillsData | null>(null);
  const [form, setForm] = useState<BillForm | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<BillsData>(`/api/finance/homes/${h.id}/bills`).then(setD).catch(() => setD(null)), [h.id]);
  useEffect(() => { load(); }, [load]);
  const done = () => { setForm(null); load(); onSaved(); };
  const fresh = (service: string): BillForm => ({ id: null, service, supplier: "", amount: "", frequency: "monthly", first_due: todayIso(), payer: "Host", property_id: d?.listings[0]?.id ?? "" });
  const set = (k: keyof BillForm, v: string) => setForm((f) => (f ? { ...f, [k]: v } : f));
  async function save() {
    if (!form) return;
    setBusy(true);
    try {
      const body = { service: form.service, supplier: form.supplier, amount: form.amount, frequency: form.frequency, first_due: form.first_due || null, payer: form.payer, property_id: form.property_id };
      await api(form.id ? `/api/bills/${form.id}` : "/api/bills", { method: form.id ? "PATCH" : "POST", body });
      done();
    } catch (e) { await alertBox((e as Error).message); } finally { setBusy(false); }
  }
  async function stop(b: HomeBill) {
    if (!(await confirmBox(`Stop tracking ${b.service}${b.supplier ? ` (${b.supplier})` : ""}? It's taken out of Finance from now on, and you can turn it back on in Bills.`, { title: `Stop ${b.service}?`, ok: "Stop tracking", danger: true }))) return;
    try { await api(`/api/bills/${b.id}`, { method: "PATCH", body: { active: false } }); done(); } catch (e) { await alertBox((e as Error).message); }
  }
  async function move(id: string) {
    try { await api(`/api/finance/homes/${h.id}/bills`, { method: "POST", body: { move: id } }); done(); } catch (e) { await alertBox((e as Error).message); }
  }
  if (!d) return <section className="fin-rb"><h3 className="fin-sub">Rent &amp; bills</h3><p className="muted">Loading…</p></section>;
  const hasRent = d.bills.some((b) => /^rent/i.test(b.service));
  const dueTxt = (b: HomeBill) => { const day = Number((b.first_due ?? "").slice(8, 10)); return b.frequency === "monthly" ? (day ? `due on the ${ord(day)}` : "due by month end") : b.first_due ? `next due ${day ? ord(day) : ""} ${mon(b.first_due.slice(0, 7))}` : ""; };

  return <section className="fin-rb" aria-label="Rent and bills">
    <div className="fin-rb-head"><h3 className="fin-sub">Rent &amp; bills</h3><Link href="/bills" className="fin-rb-link">Open Bills</Link></div>
    <p className="muted fin-rb-why">Add each once. It shows in every month here, and in <Link href="/bills">Bills</Link> to tick off as paid and match to your bank.</p>

    {d.movable.length > 0 && <div className="fin-rb-move">
      <p><b>{d.movable.length === 1 ? "1 monthly cost was typed into Finance." : `${d.movable.length} monthly costs were typed into Finance.`}</b> Move {d.movable.length === 1 ? "it" : "them"} to Bills so {d.movable.length === 1 ? "it's" : "they're"} tracked and only counted once.</p>
      <ul>{d.movable.map((m) => <li key={m.id}><span>{m.category}{m.note ? ` · ${m.note}` : ""} · {gbp2(m.amount)} a month</span><button className="btn small" onClick={() => move(m.id)}>Move to Bills</button></li>)}</ul>
    </div>}

    {d.bills.length > 0 && <ul className="fin-rb-list">{d.bills.map((b) => <li key={b.id} className={b.hostPays ? "" : "off"}>
      <div><b>{b.service}</b><small>{[b.supplier, dueTxt(b), d.listings.length > 1 ? b.listing : "", b.hostPays ? "" : (b.payer || "Not paid by you")].filter(Boolean).join(" · ")}</small></div>
      <span className={`fin-rb-st ${b.hostPays ? b.status : "na"}`}>{!b.hostPays ? "Not your cost" : b.status === "paid" ? "Paid this month" : b.status === "problem" ? "Problem" : b.due ? "Not paid yet" : "Not due this month"}</span>
      <b className="fin-amt">{b.amount === null ? "–" : `${gbp2(b.amount)} ${OFTEN[b.frequency] ?? ""}`}</b>
      <span className="fin-acts"><button onClick={() => setForm({ id: b.id, service: b.service, supplier: b.supplier, amount: b.amount === null ? "" : String(b.amount), frequency: b.frequency, first_due: b.first_due ?? "", payer: b.payer || "Host", property_id: b.property_id })}>Edit</button><button onClick={() => stop(b)}>Stop</button></span>
    </li>)}</ul>}

    {form ? <form className="fin-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <h3>{form.id ? `Change ${form.service}` : /^rent/i.test(form.service) ? "Add rent" : "Add a bill"}</h3>
      <div className="fin-form-grid">
        <label>What<select value={form.service} onChange={(e) => set("service", e.target.value)}>{(d.services.includes(form.service) ? d.services : [form.service, ...d.services]).map((x) => <option key={x}>{x}</option>)}</select></label>
        <label>Amount<span className="fin-money">£<input inputMode="decimal" value={form.amount} onChange={(e) => set("amount", e.target.value)} placeholder={/^rent/i.test(form.service) ? "3400" : "85"} required /></span></label>
        <label>How often<select value={form.frequency} onChange={(e) => set("frequency", e.target.value)}><option value="monthly">Every month</option><option value="quarterly">Every 3 months</option><option value="yearly">Every year</option><option value="once">Just once</option></select></label>
        <label>{form.frequency === "monthly" ? "First payment date" : "Next due date"}<input type="date" value={form.first_due} onChange={(e) => set("first_due", e.target.value)} required /></label>
        <label>Paid to <small>(optional)</small><input value={form.supplier} onChange={(e) => set("supplier", e.target.value)} maxLength={120} placeholder={/^rent/i.test(form.service) ? "e.g. Mr Patel or Foxtons" : "e.g. Octopus Energy"} /></label>
        <label>Who pays<select value={WHO.some(([v]) => v === form.payer) ? form.payer : "Host"} onChange={(e) => set("payer", e.target.value)}>{WHO.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        {d.listings.length > 1 && <label className="fin-wide">Listing<select value={form.property_id} onChange={(e) => set("property_id", e.target.value)}>{d.listings.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}
      </div>
      {form.frequency === "monthly" && form.first_due && <p className="fin-hint">Due on the {ord(Number(form.first_due.slice(8, 10)))} of each month{/^rent/i.test(form.service) && h.rentDaySource !== "set" ? ", so this home's months run from that day too" : ""}.</p>}
      <div className="fin-form-acts">
        <button className="btn primary" disabled={busy}>{busy ? "Saving…" : form.id ? "Save changes" : "Add"}</button>
        <button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button>
      </div>
    </form> : <div className="fin-rb-add">
      {!hasRent && <button className="btn primary" onClick={() => setForm(fresh("Rent"))}>+ Add rent</button>}
      <button className={`btn${hasRent ? " primary" : ""}`} onClick={() => setForm(fresh("Electricity"))}>+ Add a bill</button>
    </div>}
  </section>;
}
