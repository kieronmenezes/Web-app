"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";

type Stay = {
  id: string; listing_id: string; listing: string; channel: string; guest: string; guests: number | null;
  check_in: string; check_out: string; nights: number; amount: number | null; estimated: boolean; guide: number | null; value: number;
  decision: "keep" | "pass" | "fixed"; why: string; editable: boolean;
};
type Plan = {
  id: string; name: string; changeover: number; city: string; listings: { id: string; name: string }[];
  stays: Stay[]; blocks: { id: string; listing_id: string; check_in: string; check_out: string; note: string }[];
  keep: { count: number; total: number; nights: number }; pass: { count: number; total: number }; gain: number; clashes: number;
};
type Loose = { id: string; name: string; city: string; active: boolean };

const SITE: Record<string, [string, string]> = { airbnb: ["Airbnb", "#ff385c"], booking: ["Booking.com", "#003b95"], vrbo: ["Vrbo", "#1e4bd2"], direct: ["Direct", "#0f9a64"], expedia: ["Expedia", "#f5a400"], google: ["Google", "#4285f4"], plumguide: ["Plum Guide", "#6b4ce6"], other: ["Other", "#64748b"] };
const gbp = (n: number) => `£${Math.round(n).toLocaleString("en-GB")}`;
const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const diff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

export default function BestBookingsPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide bb">{me.is_admin ? <Best /> : <p className="callout">Only admins can plan bookings.</p>}</div></main>}</StaffGate>;
}

function Best() {
  const [d, setD] = useState<{ plans: Plan[]; loose: Loose[] } | null>(null);
  const [err, setErr] = useState("");
  const [edit, setEdit] = useState<Plan | "new" | null>(null);
  const load = useCallback(() => api<{ plans: Plan[]; loose: Loose[] }>("/api/best-bookings").then((r) => { setD(r); setErr(""); }).catch((e) => setErr((e as Error).message)), []);
  useEffect(() => { load(); }, [load]);

  const totals = useMemo(() => d ? d.plans.reduce((a, p) => ({ pass: a.pass + p.pass.count, extra: a.extra + p.gain, clashes: a.clashes + p.clashes }), { pass: 0, extra: 0, clashes: 0 }) : null, [d]);

  return (<>
    <header className="bb-head">
      <div>
        <span className="bb-kicker">Host Connect</span>
        <h1>Best bookings</h1>
        <p className="muted">When one home is listed more than once, bookings on the copies can overlap. TrustiHost picks the stays that earn the most for each home and marks the rest to pass on to other hosts, so nobody is left without a bed.</p>
      </div>
      <button className="mx-fix" onClick={() => setEdit("new")}>+ Group duplicate listings</button>
    </header>
    {err && <p className="callout">{err}</p>}
    {!d ? <p className="muted">Loading…</p> : d.plans.length === 0 ? (
      <section className="bb-empty">
        <div className="bb-steps">
          <div><b>1</b><span>Group the listings that are really the same home, e.g. your 3 Airbnb copies of London Bridge.</span></div>
          <div><b>2</b><span>TrustiHost lines up every booking on those copies and picks the ones that earn the most without overlapping.</span></div>
          <div><b>3</b><span>Pass the others on to hosts with space in one tap, then cancel them on Airbnb.</span></div>
        </div>
        <button className="mx-fix big" onClick={() => setEdit("new")}>Group my first home</button>
      </section>
    ) : (<>
      {totals && <div className="bb-sum">
        <div><b>{d.plans.length}</b><span>home{d.plans.length === 1 ? "" : "s"} planned</span></div>
        <div className={totals.clashes ? "warn" : ""}><b>{totals.clashes}</b><span>overlapping bookings</span></div>
        <div className={totals.pass ? "warn" : ""}><b>{totals.pass}</b><span>to pass on</span></div>
        <div className="good"><b>{gbp(totals.extra)}</b><span>more than first come, first served</span></div>
      </div>}
      {d.plans.map((p) => <HomePlan key={p.id} p={p} onEdit={() => setEdit(p)} reload={load} />)}
    </>)}
    {edit && d && <GroupSheet plan={edit === "new" ? null : edit} loose={d.loose} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load(); }} />}
  </>);
}

function HomePlan({ p, onEdit, reload }: { p: Plan; onEdit: () => void; reload: () => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? p.stays : p.stays.filter((x) => x.decision === "pass" || p.stays.some((y) => y !== x && y.check_in < x.check_out && x.check_in < y.check_out));
  const extra = p.gain;
  return (
    <section className="bb-home">
      <div className="bb-home-head">
        <div className="grow">
          <h2>{p.name}</h2>
          <span className="muted small">{p.listings.map((l) => l.name).join(" · ")}{p.changeover ? ` · ${gbp(p.changeover)} per changeover` : ""}</span>
        </div>
        <button className="mx-step" onClick={onEdit}>Edit home</button>
      </div>
      <div className="bb-tiles">
        <div className="keep"><span>Keep</span><b>{p.keep.count} stay{p.keep.count === 1 ? "" : "s"}</b><small>{gbp(p.keep.total)} · {p.keep.nights} nights</small></div>
        <div className={p.pass.count ? "pass" : ""}><span>Pass on</span><b>{p.pass.count} booking{p.pass.count === 1 ? "" : "s"}</b><small>{p.pass.count ? `${gbp(p.pass.total)} to other hosts` : "Nothing overlaps"}</small></div>
        <div className="gain"><span>Better than first come</span><b>{extra > 0 ? `+${gbp(extra)}` : "Same"}</b><small>vs taking whichever booked first</small></div>
      </div>
      <Timeline p={p} />
      {p.stays.length === 0 ? <p className="muted small">No upcoming bookings on these listings yet.</p> : <>
        <div className="bb-list-head"><b>{all ? "All upcoming stays" : shown.length ? "Overlapping bookings" : "No overlapping bookings"}</b>
          <button className="linkish" onClick={() => setAll(!all)}>{all ? "Only show overlaps" : `Show all ${p.stays.length} stays`}</button></div>
        <div className="bb-rows">{shown.map((x) => <StayRow key={x.id} x={x} city={p.city} reload={reload} />)}</div>
      </>}
    </section>
  );
}

function StayRow({ x, city, reload }: { x: Stay; city: string; reload: () => void }) {
  const [amt, setAmt] = useState(x.amount === null ? "" : String(x.amount));
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const [site, color] = SITE[x.channel] ?? SITE.other;
  async function save() {
    if (amt.trim() === (x.amount === null ? "" : String(x.amount))) return;
    setBusy(true); setErr("");
    try { await api(`/api/staff/landlord-bookings/${x.id}`, { method: "PATCH", body: { amount: amt } }); reload(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const pass = new URLSearchParams({ tab: "pass", new: "1", checkIn: x.check_in, checkOut: x.check_out, city, adults: String(x.guests ?? 2),
    ...(x.amount ? { budget: String(Math.round(x.amount)) } : {}), notes: `${x.nights} night${x.nights === 1 ? "" : "s"} booked on ${site}.` });
  return (
    <div className={`bb-row ${x.decision}`}>
      <span className="bb-badge">{x.decision === "keep" ? "✓ Keep" : x.decision === "fixed" ? "Staying now" : "Pass on"}</span>
      <div className="bb-who">
        <b>{x.guest}</b>
        <span className="muted small"><i style={{ background: color }} />{site} · {x.listing}</span>
      </div>
      <div className="bb-when"><b>{day(x.check_in)} – {day(x.check_out)}</b><span className="muted small">{x.nights} night{x.nights === 1 ? "" : "s"}{x.guests ? ` · ${x.guests} guest${x.guests === 1 ? "" : "s"}` : ""}</span></div>
      <label className="bb-amt" title={x.estimated ? "This booking site doesn't share the price. Type what the stay pays for a better plan." : "What the stay pays"}>
        <span>£</span><input inputMode="decimal" value={amt} placeholder={x.guide !== null ? `~${x.guide}` : "Add price"} disabled={busy || !x.editable} aria-label={`What ${x.guest}'s stay pays`}
          onChange={(e) => setAmt(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      </label>
      <span className="bb-why small">{err || x.why || (x.estimated ? "Price estimated from your other stays" : "")}</span>
      {x.decision === "pass" ? <Link className="mx-fix bb-go" href={`/connect?${pass}`}>Pass on →</Link> : <span className="bb-go" />}
    </div>
  );
}

/** Each listing as a lane over the coming weeks: green stays are kept, amber ones are passed on. */
function Timeline({ p }: { p: Plan }) {
  const start = today();
  const last = p.stays.reduce((m, x) => (x.check_out > m ? x.check_out : m), addDays(start, 28));
  const days = Math.min(120, Math.max(28, diff(start, last) + 2));
  const W = 30;
  const pos = (a: string, b: string) => { const s = Math.max(0, diff(start, a)), e = Math.min(days, diff(start, b)); return e <= s ? null : { left: s * W + 2, width: (e - s) * W - 4 }; };
  const months: { at: number; label: string }[] = [];
  for (let i = 0; i < days; i++) { const d = addDays(start, i); if (i === 0 || d.endsWith("-01")) months.push({ at: i, label: new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }) }); }
  return (
    <div className="bb-tl" role="img" aria-label={`Calendar for ${p.name}: kept stays in green, stays to pass on in amber`}>
      <div className="bb-tl-names">
        <span className="bb-tl-corner" />
        <span className="bb-tl-name best">Best plan</span>
        {p.listings.map((l) => <span key={l.id} className="bb-tl-name">{l.name}</span>)}
      </div>
      <div className="bb-tl-scroll">
        <div className="bb-tl-grid" style={{ width: days * W }}>
          <div className="bb-tl-days">
            {months.map((m) => <em key={m.at} style={{ left: m.at * W }}>{m.label}</em>)}
            {Array.from({ length: days }, (_, i) => { const d = addDays(start, i); return <span key={i} className={new Date(d + "T00:00:00Z").getUTCDay() % 6 === 0 ? "we" : ""} style={{ width: W }}>{Number(d.slice(8))}</span>; })}
          </div>
          <div className="bb-tl-lane best">
            {p.stays.filter((x) => x.decision !== "pass").map((x) => { const q = pos(x.check_in, x.check_out); return q && <span key={x.id} className="bb-bar keep" style={q} title={`${x.guest} · ${x.listing} · ${day(x.check_in)} – ${day(x.check_out)}`}>{x.guest}</span>; })}
          </div>
          {p.listings.map((l) => (
            <div key={l.id} className="bb-tl-lane">
              {p.blocks.filter((b) => b.listing_id === l.id).map((b) => { const q = pos(b.check_in, b.check_out); return q && <span key={b.id} className="bb-bar block" style={q} title={b.note}>{b.note}</span>; })}
              {p.stays.filter((x) => x.listing_id === l.id).map((x) => { const q = pos(x.check_in, x.check_out); return q && <span key={x.id} className={`bb-bar ${x.decision}`} style={q} title={`${x.guest} · ${day(x.check_in)} – ${day(x.check_out)} · ${x.why}`}>{x.decision === "pass" ? "↗ " : ""}{x.guest}</span>; })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function GroupSheet({ plan, loose, onClose, onDone }: { plan: Plan | null; loose: Loose[]; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(plan?.name ?? "");
  const [changeover, setChangeover] = useState(plan?.changeover ? String(plan.changeover) : "");
  const [picked, setPicked] = useState<Set<string>>(new Set(plan?.listings.map((l) => l.id) ?? []));
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const options = [...(plan?.listings.map((l) => ({ id: l.id, name: l.name, city: "", active: true })) ?? []), ...loose];
  const shown = options.filter((o) => !q.trim() || `${o.name} ${o.city}`.toLowerCase().includes(q.trim().toLowerCase()));
  async function save() {
    setBusy(true); setErr("");
    try {
      const body = { name, changeover, listingIds: [...picked] };
      if (plan) await api(`/api/best-bookings/groups/${plan.id}`, { method: "PATCH", body }); else await api("/api/best-bookings/groups", { body });
      onDone();
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  async function remove() {
    if (!plan || !confirm(`Stop treating these listings as one home? The listings and bookings stay as they are.`)) return;
    setBusy(true);
    try { await api(`/api/best-bookings/groups/${plan.id}`, { method: "DELETE" }); onDone(); } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <div className="bb-veil" role="dialog" aria-modal="true" aria-label={plan ? `Edit ${plan.name}` : "Group duplicate listings"} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="mx-sheet bb-sheet">
        <div className="mx-sheet-head">
          <div className="grow"><h3>{plan ? "Edit home" : "Group duplicate listings"}</h3><span className="muted small">Tick every listing that is really this one home. Only one guest can stay at a time.</span></div>
          <button className="mx-x" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="row">
          <div className="field grow"><label htmlFor="bb-name">Home name *</label><input id="bb-name" type="text" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. London Bridge flat" /></div>
          <div className="field" style={{ flex: "0 1 170px" }}><label htmlFor="bb-co">Cost per changeover</label><input id="bb-co" type="text" inputMode="decimal" value={changeover} onChange={(e) => setChangeover(e.target.value)} placeholder="e.g. 80" /></div>
        </div>
        <p className="muted small" style={{ margin: 0 }}>The changeover cost (cleaning, laundry) is taken off each stay, so one long stay can beat several short ones that pay a little more.</p>
        <input className="bb-search" type="search" placeholder="Search your listings" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search listings" />
        <div className="bb-picks">
          {shown.map((o) => (
            <label key={o.id} className={picked.has(o.id) ? "on" : ""}>
              <input type="checkbox" checked={picked.has(o.id)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(o.id); else n.delete(o.id); setPicked(n); }} />
              <span className="grow"><b>{o.name}</b>{o.city && <span className="muted small"> · {o.city}</span>}</span>
            </label>
          ))}
          {shown.length === 0 && <p className="muted small">No listings left to add. Each listing can only be in one home.</p>}
        </div>
        {err && <p className="callout">{err}</p>}
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          {plan ? <button className="linkish" onClick={remove} disabled={busy}>Ungroup</button> : <span className="muted small">{picked.size} listing{picked.size === 1 ? "" : "s"} ticked</span>}
          <button className="mx-fix" disabled={busy || !name.trim() || picked.size === 0} onClick={save}>{busy ? "Saving…" : plan ? "Save" : "Plan this home"}</button>
        </div>
      </section>
    </div>
  );
}
