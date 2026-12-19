"use client";
import { alertBox, confirmBox } from "@/lib/dialog";
import { DUPLICATE_PENCE } from "@/lib/plans";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import StaffGate from "@/components/StaffGate";
import { useSubGroups } from "@/components/AppShell";
import { api, ago } from "@/components/client";

type Stay = {
  id: string; listing_id: string; listing: string; channel: string; guest: string; guests: number | null;
  check_in: string; check_out: string; nights: number; amount: number | null; estimated: boolean; guide: number | null; value: number;
  decision: "keep" | "pass" | "fixed"; why: string; editable: boolean;
};
type Plan = {
  id: string; name: string; changeover: number; city: string; listings: { id: string; name: string }[];
  stays: Stay[]; blocks: { id: string; listing_id: string; check_in: string; check_out: string; note: string }[];
  keep: { count: number; total: number; nights: number }; pass: { count: number; total: number }; gain: number; clashes: number;
  review: { flag: string | null; decision: "auto" | "approved" | "rejected"; separate: boolean } | null;
};
type Loose = { id: string; name: string; city: string; active: boolean };
type Data = { plans: Plan[]; loose: Loose[]; autoClose?: boolean };

const SITE: Record<string, [string, string]> = { airbnb: ["Airbnb", "#ff385c"], booking: ["Booking.com", "#3b6fd8"], vrbo: ["Vrbo", "#3d63e0"], direct: ["Direct", "#1417c8"], expedia: ["Expedia", "#f5a400"], google: ["Google", "#4285f4"], plumguide: ["Plum Guide", "#8b6cf0"], other: ["Other", "#64748b"] };
const gbp = (n: number) => `£${Math.round(n).toLocaleString("en-GB")}`;
const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const wday = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const diff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const price = (x: Stay) => x.amount ?? x.guide ?? 0;
const money = (x: Stay) => (x.amount == null ? (x.guide ? `~${gbp(x.guide)}` : "") : gbp(x.amount));
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

export default function BestBookingsPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide bk">{me.is_admin ? <Suspense fallback={<p className="muted">Loading…</p>}><Portal /></Suspense> : <p className="callout">Only admins can plan bookings.</p>}</div></main>}</StaffGate>;
}

function Portal() {
  const router = useRouter();
  const sp = useSearchParams();
  const homeId = sp.get("home");
  const view = sp.get("view") ?? (homeId ? "home" : "overview");
  const creating = sp.get("new") === "1";
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [edit, setEdit] = useState<Plan | null>(null);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);
  const load = useCallback(() => api<Data>("/api/best-bookings").then((r) => { setD(r); setErr(""); setLoadedAt(new Date().toISOString()); }).catch((e) => setErr((e as Error).message)), []);
  useEffect(() => { load(); }, [load]);
  const go = (q: string) => router.push(`/best-bookings${q ? `?${q}` : ""}`, { scroll: false });

  // Each home in the side menu, with how many bookings it should pass on.
  useSubGroups(d?.plans.length ? [{ title: "Homes", items: d.plans.map((p) => ({ href: `/best-bookings?home=${p.id}`, label: p.name, icon: "home", n: p.pass.count || undefined, match: (_p: string, q: URLSearchParams) => q.get("home") === p.id })) }] : [],
    JSON.stringify(d?.plans.map((p) => [p.id, p.name, p.pass.count]) ?? []));

  const plan = d?.plans.find((p) => p.id === homeId) ?? null;
  return (<>
    {err && <p className="callout">{err}</p>}
    {d && view !== "overview" && <Switcher d={d} view={view} homeId={homeId} go={(q) => { router.push(`/best-bookings${q ? `?${q}` : ""}`); }} />}
    {!d ? <Deck loading /> : view === "home" && plan ? <HomeView p={plan} autoClose={!!d.autoClose} onEdit={() => setEdit(plan)} reload={load} />
      : view === "pass" ? <PassQueue d={d} reload={load} />
      : view === "groups" ? <Groups d={d} onEdit={setEdit} onNew={() => go("view=groups&new=1")} />
      : <Overview d={d} loadedAt={loadedAt} onNew={() => go("view=groups&new=1")} open={(id) => go(`home=${id}`)} />}
    {d && (creating || edit) && <GroupSheet plan={edit} loose={d.loose} others={d.plans} onClose={() => { setEdit(null); if (creating) router.replace(`/best-bookings?view=groups`, { scroll: false }); }}
      onDone={(id) => { setEdit(null); load(); if (id) router.replace(`/best-bookings?home=${id}`, { scroll: false }); else if (creating) router.replace("/best-bookings?view=groups", { scroll: false }); }} />}
  </>);
}

/* ---------- back button + one-tap switch between homes ---------- */

function Switcher({ d, view, homeId, go }: { d: Data; view: string; homeId: string | null; go: (q: string) => void }) {
  const passing = d.plans.reduce((a, p) => a + p.pass.count, 0);
  return (
    <nav className="bk-switch" aria-label="Best Bookings">
      <button className="bk-back" onClick={() => go("")}><span aria-hidden="true">←</span> All homes</button>
      <div className="bk-tabs">
        {d.plans.map((p) => (
          <button key={p.id} className={`bk-tab${view === "home" && homeId === p.id ? " on" : ""}`} aria-current={view === "home" && homeId === p.id ? "page" : undefined} onClick={() => go(`home=${p.id}`)}>
            {p.name}{p.pass.count > 0 && <em>{p.pass.count}</em>}
          </button>
        ))}
        <button className={`bk-tab q${view === "pass" ? " on" : ""}`} aria-current={view === "pass" ? "page" : undefined} onClick={() => go("view=pass")}>Pass-on queue{passing > 0 && <em>{passing}</em>}</button>
        <button className={`bk-tab${view === "groups" ? " on" : ""}`} aria-current={view === "groups" ? "page" : undefined} onClick={() => go("view=groups")}>Listing groups</button>
      </div>
    </nav>
  );
}

/* ---------- overview: the command deck ---------- */

function Deck({ loading, d, loadedAt, onNew }: { loading?: boolean; d?: Data; loadedAt?: string | null; onNew?: () => void }) {
  const t = d ? d.plans.reduce((a, p) => ({ keep: a.keep + p.keep.total, nights: a.nights + p.keep.nights, pass: a.pass + p.pass.count, passWorth: a.passWorth + p.pass.total, gain: a.gain + p.gain, clashes: a.clashes + p.clashes, listings: a.listings + p.listings.length }),
    { keep: 0, nights: 0, pass: 0, passWorth: 0, gain: 0, clashes: 0, listings: 0 }) : null;
  return (
    <section className="bk-deck">
      <div className="bk-deck-top">
        <div>
          <span className="bk-kicker"><i />Best Bookings · live plan</span>
          <h1>Every home, filled with the stays that earn the most.</h1>
          <p>Bookings on duplicate listings are lined up for each real home. TrustiHost keeps the best mix and queues the overlapping ones to pass on, so no guest is left without a bed.</p>
        </div>
        {onNew && <button className="bk-cta" onClick={onNew}><span>+</span> New listing group</button>}
      </div>
      <div className="bk-metrics">
        <div><span>Earning from kept stays</span><b>{t ? gbp(t.keep) : "—"}</b><small>{t ? `${t.nights} nights booked` : loading ? "Reading your calendars…" : ""}</small></div>
        <div className="hot"><span>To pass on</span><b>{t ? t.pass : "—"}</b><small>{t ? (t.pass ? `${gbp(t.passWorth)} to other hosts` : "Nothing overlaps") : ""}</small></div>
        <div className="glow"><span>Better than first come</span><b>{t ? `+${gbp(t.gain)}` : "—"}</b><small>vs keeping whichever booked first</small></div>
        <div><span>Planned</span><b>{d ? d.plans.length : "—"}</b><small>{t ? `${plural(d!.plans.length, "home")} · ${plural(t.listings, "listing")}` : ""}</small></div>
      </div>
      {loadedAt && <span className="bk-stamp">Plan worked out {ago(loadedAt)}</span>}
    </section>
  );
}

function Overview({ d, loadedAt, onNew, open }: { d: Data; loadedAt: string | null; onNew: () => void; open: (id: string) => void }) {
  return (<>
    <Deck d={d} loadedAt={loadedAt} onNew={onNew} />
    {d.plans.length === 0 ? <Start onNew={onNew} /> : (
      <div className="bk-homes">
        {d.plans.map((p) => (
          <button key={p.id} className={`bk-home${p.pass.count ? " alert" : ""}`} onClick={() => open(p.id)}>
            <div className="bk-home-top">
              <span className="bk-orb" aria-hidden="true">{p.name.slice(0, 1).toUpperCase()}</span>
              <span className="grow"><b>{p.name}</b><small>{plural(p.listings.length, "listing")}{p.city ? ` · ${p.city}` : ""}</small></span>
              {p.pass.count ? <em className="bk-chip hot">{p.pass.count} to pass on</em> : <em className="bk-chip ok">All clear</em>}
            </div>
            <Timeline p={p} days={21} compact />
            <div className="bk-home-nums">
              <span><b>{gbp(p.keep.total)}</b> kept</span>
              <span><b>{p.keep.nights}</b> nights</span>
              <span className="g"><b>+{gbp(p.gain)}</b> vs first come</span>
            </div>
          </button>
        ))}
        <button className="bk-home add" onClick={onNew}><span className="bk-plus">+</span><b>New listing group</b><small>Group the listings that are really one home</small></button>
      </div>
    )}
    {d.plans.length > 0 && <Welcome />}
  </>);
}

type Welcome = { settings: { enabled: boolean; days_before: number; message: string }; sent: Record<string, string> };
/** Welcome questions for the guests Best Bookings keeps: sent once, a few days before arrival, in the guest's language. */
function Welcome() {
  const [w, setW] = useState<Welcome | null>(null);
  const [f, setF] = useState<Welcome["settings"] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState(""), [err, setErr] = useState("");
  useEffect(() => { api<Welcome>("/api/best-bookings/welcome").then((r) => { setW(r); setF(r.settings); }).catch(() => {}); }, []);
  if (!w || !f) return null;
  async function save(next: Welcome["settings"]) {
    setBusy(true); setErr(""); setMsg("");
    try {
      const r = await api<{ settings: Welcome["settings"]; sent: number }>("/api/best-bookings/welcome", { method: "PUT", body: next });
      setW({ ...w!, settings: r.settings }); setF(r.settings);
      setMsg(r.settings.enabled ? `On. ${r.sent ? `Sent to ${r.sent} guest${r.sent === 1 ? "" : "s"} arriving soon. ` : ""}Kept guests get it ${r.settings.days_before} days before arrival.` : "Switched off.");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const sentCount = Object.keys(w.sent).length;
  return (
    <section className="bk-welcome">
      <div className="bk-welcome-top">
        <span className="bk-orb" aria-hidden="true">✉</span>
        <div className="grow"><b>Welcome questions for kept guests</b>
          <small>Guests whose stay you&apos;re keeping get a friendly message {f.days_before} days before arrival: arrival time, who&apos;s coming, the occasion and anything to have ready. Sent once, in their language, through the booking site.{sentCount ? ` Sent to ${sentCount} guest${sentCount === 1 ? "" : "s"} so far.` : ""}</small></div>
        <label className="bk-switch"><input type="checkbox" checked={w.settings.enabled} disabled={busy} onChange={(e) => save({ ...f, enabled: e.target.checked })} /><span>{w.settings.enabled ? "On" : "Off"}</span></label>
      </div>
      <button className="ap-link small" onClick={() => setOpen(!open)}>{open ? "Hide the message" : "Edit the message"}</button>
      {open && <div className="bk-welcome-edit">
        <label className="field"><span className="label">Days before arrival</span><input type="number" min={1} max={30} value={f.days_before} onChange={(e) => setF({ ...f, days_before: Number(e.target.value) })} /></label>
        <label className="field"><span className="label">Message</span><textarea rows={10} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} />
          <span className="muted small">{"{first_name}"}, {"{home}"} and {"{check_in}"} are filled in for each guest.</span></label>
        <button className="btn primary small" disabled={busy} onClick={() => save(f)}>{busy ? "Saving…" : "Save"}</button>
      </div>}
      {msg && <p className="callout small ok">{msg}</p>}
      {err && <p className="callout small">{err}</p>}
    </section>
  );
}

function Start({ onNew }: { onNew: () => void }) {
  return (
    <section className="bk-start">
      {[["1", "Group", "Tick every listing that is really the same home, e.g. your 3 Airbnb copies of London Bridge."],
        ["2", "Plan", "TrustiHost lines up every booking on those copies and keeps the ones that earn the most without overlapping."],
        ["3", "Pass on", "The overlapping bookings go to Host Connect in one tap. Then cancel them on the booking site."]].map(([n, t, x]) => (
        <div key={n}><b>{n}</b><span><strong>{t}</strong>{x}</span></div>
      ))}
      <button className="bk-cta" onClick={onNew}><span>+</span> Create your first listing group</button>
    </section>
  );
}

/* ---------- one home ---------- */

function HomeView({ p, autoClose, onEdit, reload }: { p: Plan; autoClose: boolean; onEdit: () => void; reload: () => void }) {
  // Nights picked by tapping the timeline, one listing and one night each ("listingId|YYYY-MM-DD").
  const [picks, setPicks] = useState<Set<string>>(new Set());
  const [sent, setSent] = useState<{ ok: boolean; text: string } | null>(null);
  function pick(listingId: string | null, night: string) {
    if (night < today()) return;
    setPicks((cur) => {
      const n = new Set(cur);
      // Tapping a date at the top picks (or un-picks) that night on every listing.
      const keys = (listingId ? [listingId] : p.listings.map((l) => l.id)).map((l) => `${l}|${night}`);
      const allOn = keys.every((k) => n.has(k));
      for (const k of keys) { if (allOn) n.delete(k); else n.add(k); }
      return n;
    });
  }
  async function unblock(b: { id: string; listing_id: string; check_in: string; check_out: string; note: string }) {
    const name = p.listings.find((l) => l.id === b.listing_id)?.name ?? "this listing";
    if (!(await confirmBox(`Open ${day(b.check_in)} – ${day(addDays(b.check_out, -1))} again on ${name}?\n\nThe “${b.note}” block is removed${autoClose ? ", and the nights open again on Airbnb, Booking.com and Vrbo unless a booking needs them" : ""}.`, { ok: "Open the dates" }))) return;
    try { const r = await api<{ sent: Sent }>("/api/best-bookings/block", { method: "DELETE", body: { groupId: p.id, id: b.id } }); reload(); setSent(sentText(r.sent, "opened")); }
    catch (e) { alertBox((e as Error).message); }
  }
  const [all, setAll] = useState(false);
  const overlapping = p.stays.filter((x) => x.decision === "pass" || p.stays.some((y) => y !== x && y.check_in < x.check_out && x.check_in < y.check_out));
  const shown = all ? p.stays : overlapping;
  return (<>
    <section className="bk-deck slim">
      <div className="bk-deck-top">
        <div>
          <span className="bk-kicker"><i />Listing group</span>
          <h1>{p.name}</h1>
          <p>{p.listings.map((l) => l.name).join(" · ")}{p.changeover ? ` · ${gbp(p.changeover)} per changeover` : ""}</p>
        </div>
        <button className="bk-ghost" onClick={onEdit}>Edit group</button>
      </div>
      <div className="bk-metrics">
        <div><span>Keep</span><b>{plural(p.keep.count, "stay")}</b><small>{gbp(p.keep.total)} · {p.keep.nights} nights</small></div>
        <div className={p.pass.count ? "hot" : ""}><span>Pass on</span><b>{p.pass.count}</b><small>{p.pass.count ? `${gbp(p.pass.total)} to other hosts` : "Nothing overlaps"}</small></div>
        <div className="glow"><span>Better than first come</span><b>{p.gain ? `+${gbp(p.gain)}` : "Same"}</b><small>vs keeping whichever booked first</small></div>
      </div>
      {p.listings.length > 1 && p.review?.decision !== "rejected" && <p className={`bk-sync${autoClose ? "" : " off"}`} role="status">
        {autoClose
          ? <><b>Calendars in step</b> Dates of stays you keep are closed on all {p.listings.length} listings. Nights you block are closed on the listings you picked. Dates only held by stays you pass on stay open for a better booking. If a kept guest cancels, a waiting booking takes their place, or the dates open again on every listing.</>
          : <><b>Calendars not being synced</b> TrustiHost isn&apos;t allowed to change your booking sites&apos; calendars (Integrations → Booking sites), so close booked dates on the other listings yourself.</>}
      </p>}
      {autoClose && <CalendarCheckPanel p={p} />}
    </section>
    {p.review?.separate && <section className="bk-review" role="status">
      <b>Billed as separate homes</b>
      <p>{p.review.decision === "rejected" ? "TrustiHost reviewed this group and these listings are separate homes, so each one is billed at your package price." : p.review.flag}</p>
      <p className="small">Duplicate listings are {gbp(DUPLICATE_PENCE / 100)} a month because they&apos;re the same home. {p.review.decision === "rejected" ? "If something has changed, contact TrustiHost support." : "If these really are one home, fix the postcode on the Listings page, or contact TrustiHost support to review it."} Best Bookings keeps working either way.</p>
    </section>}
    <section className="bk-panel">
      <div className="bk-panel-h"><b>Timeline</b><span className="bk-legend"><i className="k" />Kept<i className="p" />Pass on<i className="b" />Blocked</span>
</div>
      <p className="bk-pickhint">Tap a night on a listing to pick it, and tap again to un-pick it. Tap a date at the top to pick that night on every listing. Then press Block.</p>
      <Timeline p={p} onBlock={unblock} onPick={pick} picks={picks} />
      {picks.size > 0 && <BlockBar p={p} picks={picks} autoClose={autoClose} clear={() => setPicks(new Set())} done={(r) => { setPicks(new Set()); setSent(r); reload(); }} />}
      {sent && <p className={`bk-sent${sent.ok ? "" : " warn"}`} role="status">{sent.text} <button type="button" className="linkish" onClick={() => setSent(null)}>OK</button></p>}
    </section>
    <Months p={p} />
    <section className="bk-panel">
      <div className="bk-panel-h"><b>{all ? "All upcoming stays" : overlapping.length ? "Overlapping bookings" : "No overlapping bookings"}</b>
        {p.stays.length > 0 && <button className="linkish" onClick={() => setAll(!all)}>{all ? "Only overlaps" : `Show all ${p.stays.length}`}</button>}</div>
      {p.stays.length === 0 ? <p className="muted small">No upcoming bookings on these listings yet.</p>
        : <div className="bk-rows">{shown.map((x) => <StayRow key={x.id} x={x} city={p.city} reload={reload} />)}</div>}
    </section>
  </>);
}

function StayRow({ x, city, reload, home }: { x: Stay; city: string; reload: () => void; home?: string }) {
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
    ...(x.amount ? { budget: String(Math.round(x.amount)) } : {}), notes: `${plural(x.nights, "night")} booked on ${site}.` });
  return (
    <div className={`bk-row ${x.decision}`}>
      <span className="bk-badge">{x.decision === "keep" ? "Keep" : x.decision === "fixed" ? "Staying" : "Pass on"}</span>
      <div className="bk-who"><b>{x.guest}</b><span><i style={{ background: color }} />{site} · {x.listing}{home ? ` · ${home}` : ""}</span></div>
      <div className="bk-when"><b>{day(x.check_in)} → {day(x.check_out)}</b><span>{wday(x.check_in)} · {plural(x.nights, "night")}{x.guests ? ` · ${plural(x.guests, "guest")}` : ""}</span></div>
      <label className="bk-amt" title={x.estimated ? "This booking site doesn't share the price. Type what the stay pays for a better plan." : "What the stay pays"}>
        <span>£</span><input inputMode="decimal" value={amt} placeholder={x.guide !== null ? `~${x.guide}` : "Price"} disabled={busy || !x.editable} aria-label={`What ${x.guest}'s stay pays`}
          onChange={(e) => setAmt(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      </label>
      <span className="bk-why">{err || x.why || (x.estimated ? "Price estimated from your other stays" : "")}</span>
      {x.decision === "pass" ? <Link className="bk-go" href={`/connect?${pass}`}>Pass on <span aria-hidden="true">→</span></Link> : <span />}
    </div>
  );
}

/* ---------- pass-on queue ---------- */

function PassQueue({ d, reload }: { d: Data; reload: () => void }) {
  const rows = useMemo(() => d.plans.flatMap((p) => p.stays.filter((x) => x.decision === "pass").map((x) => ({ x, p }))).sort((a, b) => a.x.check_in.localeCompare(b.x.check_in)), [d]);
  const t = today();
  const soon = rows.filter(({ x }) => diff(t, x.check_in) <= 14).length;
  return (<>
    <section className="bk-deck slim">
      <div className="bk-deck-top"><div>
        <span className="bk-kicker"><i />Pass-on queue</span>
        <h1>{rows.length ? `${plural(rows.length, "booking")} to pass on` : "Nothing to pass on"}</h1>
        <p>Bookings that overlap a better stay in the same home. Pass each one to Host Connect, then cancel it on the booking site. Soonest first.</p>
      </div></div>
      <div className="bk-metrics">
        <div className={soon ? "hot" : ""}><span>Arriving in 2 weeks</span><b>{soon}</b><small>{soon ? "Do these first" : "Nothing urgent"}</small></div>
        <div><span>Worth</span><b>{gbp(rows.reduce((a, { x }) => a + (x.amount ?? x.guide ?? 0), 0))}</b><small>to other hosts</small></div>
        <div><span>Homes</span><b>{new Set(rows.map(({ p }) => p.id)).size}</b><small>with overlaps</small></div>
      </div>
    </section>
    <section className="bk-panel">
      {rows.length === 0 ? <div className="bk-clear"><span>✓</span><b>All clear</b><p className="muted">No overlapping bookings in any listing group.</p></div>
        : <div className="bk-rows">{rows.map(({ x, p }) => (
          <div key={x.id} className="bk-q">
            {diff(t, x.check_in) <= 14 && <span className="bk-soon">Arrives {diff(t, x.check_in) <= 0 ? "today" : `in ${plural(diff(t, x.check_in), "day")}`}</span>}
            <StayRow x={x} city={p.city} reload={reload} home={p.name} />
          </div>
        ))}</div>}
    </section>
  </>);
}

/* ---------- listing groups ---------- */

function Groups({ d, onEdit, onNew }: { d: Data; onEdit: (p: Plan) => void; onNew: () => void }) {
  return (<>
    <section className="bk-deck slim">
      <div className="bk-deck-top">
        <div>
          <span className="bk-kicker"><i />Listing groups</span>
          <h1>Which listings are the same home</h1>
          <p>Each group is one real home. Only one guest can stay at a time, so bookings across its listings are planned together.</p>
        </div>
        <button className="bk-cta" onClick={onNew}><span>+</span> New listing group</button>
      </div>
    </section>
    <div className="bk-groups">
      {d.plans.map((p) => (
        <div key={p.id} className="bk-group">
          <div className="bk-group-h"><span className="bk-orb" aria-hidden="true">{p.name.slice(0, 1).toUpperCase()}</span>
            <span className="grow"><b>{p.name}</b><small>{plural(p.listings.length, "listing")}{p.changeover ? ` · ${gbp(p.changeover)} per changeover` : ""}</small></span>
            <Link className="bk-ghost sm" href={`/best-bookings?home=${p.id}`}>Open plan</Link>
            <button className="bk-ghost sm" onClick={() => onEdit(p)}>Edit</button></div>
          <div className="bk-tags">{p.listings.map((l) => <span key={l.id}>{l.name}</span>)}</div>
        </div>
      ))}
      <button className="bk-group add" onClick={onNew}><span className="bk-plus">+</span><b>New listing group</b><small>{plural(d.loose.length, "listing")} not in a group yet</small></button>
    </div>
  </>);
}

/* ---------- timeline ---------- */

/* Money per month: each stay's price is split across the months its nights fall in. */
function Months({ p }: { p: Plan }) {
  const t = today();
  const first = t.slice(0, 7);
  const cells = new Map<string, { keep: number; pass: number; nights: number; est: boolean }>();
  const cell = (row: string, m: string) => { const k = `${row}|${m}`; let c = cells.get(k); if (!c) cells.set(k, (c = { keep: 0, pass: 0, nights: 0, est: false })); return c; };
  let lastM = first;
  for (const x of p.stays) {
    const per = x.nights ? price(x) / x.nights : 0;
    for (let i = 0; i < x.nights; i++) {
      const m = addDays(x.check_in, i).slice(0, 7);
      if (m < first) continue;
      if (m > lastM) lastM = m;
      for (const row of [x.listing_id, "__best", "__all"]) {
        if (row === "__best" && x.decision === "pass") continue;
        const c = cell(row, m);
        if (x.decision === "pass") c.pass += per; else { c.keep += per; c.nights += 1; }
        if (x.amount == null && x.guide) c.est = true;
      }
    }
  }
  const months: string[] = [];
  for (let m = first; m <= lastM && months.length < 12; ) { months.push(m); const [y, mo] = m.split("-").map(Number); m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`; }
  const label = (m: string) => new Date(m + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
  const inMonth = (m: string) => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo, 0)).getUTCDate(); };
  const sum = (row: string, f: "keep" | "pass") => months.reduce((a, m) => a + (cells.get(`${row}|${m}`)?.[f] ?? 0), 0);
  const est = (row: string, m?: string) => (m ? cells.get(`${row}|${m}`)?.est : months.some((mm) => cells.get(`${row}|${mm}`)?.est)) ? "~" : "";
  const v = (n: number, e: string) => (n ? `${e}${gbp(n)}` : "–");
  if (!p.stays.length) return null;
  return (
    <section className="bk-panel">
      <div className="bk-panel-h"><b>Money by month</b><span className="bk-legend"><i className="k" />Kept<i className="p" />Passed on</span></div>
      <div className="bk-mo-scroll">
        <table className="bk-mo">
          <thead><tr><th>Listing</th>{months.map((m) => <th key={m}>{label(m)}</th>)}<th className="tot">Total</th></tr></thead>
          <tbody>
            <tr className="best"><th>Best plan<small>what you keep</small></th>
              {months.map((m) => { const c = cells.get(`__best|${m}`); return <td key={m}><b>{v(c?.keep ?? 0, est("__best", m))}</b><small>{c?.nights ?? 0}/{inMonth(m)} nights</small></td>; })}
              <td className="tot"><b>{v(sum("__best", "keep"), est("__best"))}</b><small>{p.keep.nights} nights</small></td></tr>
            {p.listings.map((l) => (
              <tr key={l.id}><th title={l.name}>{l.name}</th>
                {months.map((m) => { const c = cells.get(`${l.id}|${m}`); return <td key={m}><b className={c?.keep ? "" : "nil"}>{v(c?.keep ?? 0, est(l.id, m))}</b>{c?.pass ? <small className="ps">↗ {est(l.id, m)}{gbp(c.pass)}</small> : null}</td>; })}
                <td className="tot"><b className={sum(l.id, "keep") ? "" : "nil"}>{v(sum(l.id, "keep"), est(l.id))}</b>{sum(l.id, "pass") ? <small className="ps">↗ {est(l.id)}{gbp(sum(l.id, "pass"))}</small> : null}</td></tr>
            ))}
            <tr className="passed"><th>Passed on<small>to other hosts</small></th>
              {months.map((m) => <td key={m}><b>{v(cells.get(`__all|${m}`)?.pass ?? 0, "")}</b></td>)}
              <td className="tot"><b>{v(sum("__all", "pass"), "")}</b></td></tr>
          </tbody>
        </table>
      </div>
      <p className="muted small">Each stay is split across the months its nights fall in. Prices with ~ are estimates; type the real price in the list below to firm them up.</p>
    </section>
  );
}

type Sent = { closed: number; opened: number; failed: number; error?: string; off?: "not_allowed" | "not_connected" };
/** What happened on the booking sites, in a sentence for the host. */
type Check = { paused?: boolean; id: string; name: string; nights: number; repullOpen: string[]; airbnbOpen: string[] | null; airbnbNote: string | null; resent: number; error: string | null };
const nightsList = (d: string[]) => d.slice(0, 6).map(day).join(", ") + (d.length > 6 ? ` and ${d.length - 6} more` : "");
/** One line on what Repull and Airbnb show after a block. */
function checkText(c: Check[]): { ok: boolean; text: string } {
  const bad = c.filter((x) => !x.paused && (x.error || x.repullOpen.length || (x.airbnbOpen && x.airbnbOpen.length)));
  if (!bad.length) {
    const air = c.some((x) => x.airbnbOpen !== null);
    return { ok: true, text: air ? "Checked: closed in Repull and on Airbnb." : "Checked: closed in Repull. Airbnb's own calendar couldn't be read yet, so tap Check Airbnb in a few minutes." };
  }
  return { ok: false, text: bad.map((x) => x.error ? `${x.name}: ${x.error}` : x.repullOpen.length ? `${x.name}: Repull still shows ${nightsList(x.repullOpen)} open.` : `${x.name}: Airbnb still shows ${nightsList(x.airbnbOpen!)} open.`).join(" ") + " Tap Check Airbnb in a few minutes to try again." };
}

/** Reads back every night TrustiHost has blocked on this home from Repull and Airbnb, and re-sends any still open. */
function CalendarCheckPanel({ p }: { p: Plan }) {
  const [busy, setBusy] = useState(false), [res, setRes] = useState<Check[] | null>(null), [err, setErr] = useState("");
  async function run() {
    setBusy(true); setErr("");
    try { setRes((await api<{ check: Check[] }>("/api/best-bookings/check", { body: { groupId: p.id } })).check); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return <div className="bk-check">
    <div className="bk-check-h">
      <span><b>Are my blocks on Airbnb?</b> Reads back every night TrustiHost has blocked and sends any that are still open again.</span>
      <button type="button" className="bk-ghost sm" onClick={run} disabled={busy}>{busy ? "Checking Repull and Airbnb…" : "Check Airbnb"}</button>
    </div>
    {err && <p className="bk-blockwarn" role="alert">{err}</p>}
    {res && <ul className="bk-check-list">
      {res.map((x) => {
        const repullOk = !x.error && !x.repullOpen.length, airOk = x.airbnbOpen !== null && !x.airbnbOpen.length;
        if (x.paused) return <li key={x.id} className="off"><b>{x.name}</b><span>Switched off in TrustiHost (not on your plan), so it isn&apos;t checked.</span></li>;
        return <li key={x.id} className={repullOk && (airOk || x.airbnbOpen === null) && !x.error ? "ok" : "bad"}>
          <b>{x.name}</b>
          {x.nights === 0 ? <span>No blocked nights to check.</span> : <>
            <span>{x.nights} blocked {x.nights === 1 ? "night" : "nights"}</span>
            <span className={repullOk ? "y" : "n"}>Repull: {x.error ? x.error : repullOk ? "all closed ✓" : `${nightsList(x.repullOpen)} still open`}</span>
            <span className={airOk ? "y" : x.airbnbOpen === null ? "" : "n"}>Airbnb: {x.airbnbOpen === null ? (x.airbnbNote ?? "not checked") : airOk ? "all closed ✓" : `${nightsList(x.airbnbOpen)} still open`}{x.airbnbOpen !== null && x.airbnbNote ? ` (${x.airbnbNote})` : ""}</span>
            {x.resent > 0 && <span>Sent {x.resent} {x.resent === 1 ? "night" : "nights"} again.</span>}
          </>}
        </li>;
      })}
    </ul>}
  </div>;
}

function sentText(r: Sent, what: "closed" | "opened"): { ok: boolean; text: string } {
  if (r.off === "not_allowed") return { ok: false, text: "Saved in TrustiHost, but not sent to Airbnb: you've chosen not to let TrustiHost change your booking sites' calendars (Integrations → Booking sites). Change it there, or update Airbnb yourself." };
  if (r.off === "not_connected") return { ok: false, text: "Saved in TrustiHost. These listings aren't connected through Repull, so Airbnb can't be updated from here. Update Airbnb yourself." };
  if (r.failed) return { ok: false, text: `Saved in TrustiHost, but Airbnb didn't accept the change yet${r.error ? ` (${r.error})` : ""}. TrustiHost tries again on the next sync, within 10 minutes.` };
  const n = what === "closed" ? r.closed : r.opened;
  return { ok: true, text: n ? `Done: ${n} night${n === 1 ? "" : "s"} ${what} on Airbnb, Booking.com and Vrbo just now. Airbnb's app can take a minute to show it.` : `Done. Airbnb already had ${what === "closed" ? "those nights closed" : "those nights open"}.` };
}
const REASONS = ["Owner stay", "Repairs", "Not available", "Deep clean"];
function BlockBar({ p, picks, autoClose, clear, done }: { p: Plan; picks: Set<string>; autoClose: boolean; clear: () => void; done: (r: { ok: boolean; text: string }) => void }) {
  const [why, setWhy] = useState(REASONS[0]), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const list = [...picks].map((k) => { const [listingId, night] = k.split("|"); return { listingId, night }; });
  const byListing = p.listings.map((l) => ({ l, nights: list.filter((x) => x.listingId === l.id).map((x) => x.night).sort() })).filter((x) => x.nights.length);
  const clash = p.stays.filter((x) => x.decision !== "pass" && list.some((y) => y.listingId === x.listing_id && y.night >= x.check_in && y.night < x.check_out));
  async function save() {
    setBusy(true); setErr("");
    try {
      const r = await api<{ sent: Sent; check: Check[] | null }>("/api/best-bookings/block", { body: { groupId: p.id, nights: list, note: why.trim() || "Blocked" } });
      const s = sentText(r.sent, "closed"), c = r.check ? checkText(r.check) : null;
      done(c ? { ok: s.ok && c.ok, text: `${s.text} ${c.text}` } : s);
    }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <form className="bk-blockform" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <p className="bk-blockhint"><b>{plural(list.length, "night")} picked</b>{byListing.map(({ l, nights }) => <span key={l.id} className="bk-pickline">{l.name}: {nights.map(day).join(", ")}</span>)}
        {autoClose ? "They're closed on those listings on Airbnb, Booking.com and Vrbo straight away." : "Calendar changes to the booking sites are switched off, so close them there yourself."}</p>
      <label>Reason<input list="bk-reasons" maxLength={80} value={why} onChange={(e) => setWhy(e.target.value)} /><datalist id="bk-reasons">{REASONS.map((r) => <option key={r} value={r} />)}</datalist></label>
      {clash.length > 0 && <p className="bk-blockwarn" role="alert">{clash.map((x) => `${x.guest} (${x.listing}, ${day(x.check_in)} – ${day(x.check_out)})`).join(", ")} {clash.length === 1 ? "is" : "are"} booked on those nights. Blocking moves {clash.length === 1 ? "it" : "them"} to pass on. The booking itself isn&apos;t cancelled on Airbnb.</p>}
      {err && <p className="bk-blockwarn" role="alert">{err}</p>}
      <div className="bk-blockact">
        <button className="bk-cta" disabled={busy}>{busy ? "Sending to Airbnb…" : `Block ${plural(list.length, "night")}`}</button>
        <button type="button" className="bk-ghost sm" onClick={clear} disabled={busy}>Clear</button>
      </div>
    </form>
  );
}

function Timeline({ p, days: fixed, compact, onBlock, onPick, picks }: { p: Plan; days?: number; compact?: boolean; onBlock?: (b: Plan["blocks"][number]) => void;
  onPick?: (listingId: string | null, night: string) => void; picks?: Set<string> }) {
  const start = today();
  const last = p.stays.reduce((m, x) => (x.check_out > m ? x.check_out : m), addDays(start, 28));
  const days = fixed ?? Math.min(120, Math.max(28, diff(start, last) + 2));
  const W = compact ? 16 : 32;
  const pos = (a: string, b: string) => { const s = Math.max(0, diff(start, a)), e = Math.min(days, diff(start, b)); return e <= s ? null : { left: s * W + 2, width: (e - s) * W - 4 }; };
  const months: { at: number; label: string }[] = [];
  for (let i = 0; i < days; i++) { const d = addDays(start, i); if (i === 0 || d.endsWith("-01")) months.push({ at: i, label: new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }) }); }
  const lanes = compact ? [] : p.listings;
  return (
    <div className={`bk-tl${compact ? " compact" : ""}`} role="img" aria-label={`Timeline for ${p.name}: kept stays glow green, stays to pass on are amber`}>
      {!compact && <div className="bk-tl-names">
        <span className="bk-tl-corner" />
        <span className="bk-tl-name best">Best plan</span>
        {lanes.map((l) => <span key={l.id} className="bk-tl-name" title={l.name}><span>{l.name}</span></span>)}
      </div>}
      <div className="bk-tl-scroll">
        <div className={`bk-tl-grid${onPick ? " pickable" : ""}`} style={{ width: days * W, backgroundSize: `${W}px 100%` }}
          onClick={onPick ? (e) => {
            const el = e.target as HTMLElement;
            if (el.closest("button")) return; // a block or date button handles its own tap
            const lane = el.closest<HTMLElement>("[data-listing]"); // only a listing's own row picks a night
            if (!lane) return;
            const i = Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / W);
            if (i >= 0 && i < days) onPick(lane.dataset.listing!, addDays(start, i));
          } : undefined}>
          <span className="bk-now" aria-hidden="true" />
          {!compact && <div className="bk-tl-days">
            {months.map((m) => <em key={m.at} style={{ left: m.at * W }}>{m.label}</em>)}
            {Array.from({ length: days }, (_, i) => { const d = addDays(start, i); const we = new Date(d + "T00:00:00Z").getUTCDay() % 6 === 0;
              const n = picks ? p.listings.filter((l) => picks.has(`${l.id}|${d}`)).length : 0;
              const on = n > 0 && n === p.listings.length;
              return onPick
                ? <button key={i} type="button" className={`bk-day${we ? " we" : ""}${on ? " on" : n ? " part" : ""}`} style={{ width: W }} aria-pressed={on} aria-label={`Pick the night of ${day(d)} on every listing`} disabled={d < start} onClick={() => onPick(null, d)}>{Number(d.slice(8))}</button>
                : <span key={i} className={we ? "we" : ""} style={{ width: W }}>{Number(d.slice(8))}</span>; })}
          </div>}
          <div className="bk-tl-lane best">
            {(() => { const kept = p.stays.filter((x) => x.decision !== "pass"); const row = new Map<string, number>(); const ends: string[] = [];
              for (const x of [...kept].sort((m, n) => m.check_in.localeCompare(n.check_in))) { let r = ends.findIndex((e) => e <= x.check_in); if (r < 0) { r = ends.length; ends.push(""); } ends[r] = x.check_out; row.set(x.id, r); }
              const rows = Math.max(1, ends.length);
              return kept.map((x) => { const q0 = pos(x.check_in, x.check_out); const q = q0 && (rows > 1 ? { ...q0, top: 3 + (row.get(x.id)! * 36) / rows, height: 36 / rows - 2 } : q0); return q && <span key={x.id} className={`bk-bar keep${rows > 1 ? " stacked" : ""}`} style={q} title={`${x.guest} · ${x.listing} · ${day(x.check_in)} – ${day(x.check_out)} · ${money(x) || "no price"}`}>{compact ? "" : <>{x.guest}{money(x) && x.nights >= 4 && <b>{money(x)}</b>}</>}</span>; }); })()}
          </div>
          {compact && <div className="bk-tl-lane pass">
            {p.stays.filter((x) => x.decision === "pass").map((x) => { const q = pos(x.check_in, x.check_out); return q && <span key={x.id} className="bk-bar pass" style={q} title={`Pass on: ${x.guest} · ${day(x.check_in)} – ${day(x.check_out)}`} />; })}
          </div>}
          {lanes.map((l) => (
            <div key={l.id} className="bk-tl-lane" data-listing={onPick ? l.id : undefined}>
              {picks && [...picks].filter((k) => k.startsWith(l.id + "|")).map((k) => { const i = diff(start, k.slice(l.id.length + 1)); return i >= 0 && i < days && <span key={k} className="bk-cell-on" aria-hidden="true" style={{ left: i * W, width: W }} />; })}
              {p.blocks.filter((b) => b.listing_id === l.id).map((b) => { const q = pos(b.check_in, b.check_out); return q && (onBlock
                ? <button key={b.id} type="button" className="bk-bar block" style={q} title={`${b.note} · ${day(b.check_in)} – ${day(b.check_out)} · tap to open the dates again`} onClick={() => onBlock(b)}>{b.note}</button>
                : <span key={b.id} className="bk-bar block" style={q} title={b.note}>{b.note}</span>); })}
              {p.stays.filter((x) => x.listing_id === l.id).map((x) => { const q = pos(x.check_in, x.check_out); return q && <span key={x.id} className={`bk-bar ${x.decision}`} style={q} title={`${x.guest} · ${day(x.check_in)} – ${day(x.check_out)} · ${money(x) || "no price"} · ${x.why}`}>{x.decision === "pass" ? "↗ " : ""}{x.guest}{money(x) && x.nights >= 4 && <b>{money(x)}</b>}</span>; })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- create / edit a listing group ---------- */

function GroupSheet({ plan, loose, others, onClose, onDone }: { plan: Plan | null; loose: Loose[]; others: Plan[]; onClose: () => void; onDone: (id?: string) => void }) {
  const [name, setName] = useState(plan?.name ?? "");
  const [changeover, setChangeover] = useState(plan?.changeover ? String(plan.changeover) : "");
  const [sure, setSure] = useState(!!plan);
  const [picked, setPicked] = useState<Set<string>>(new Set(plan?.listings.map((l) => l.id) ?? []));
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  // Listings already in another group can be moved here (a listing can only be in one group).
  const elsewhere = others.filter((g) => g.id !== plan?.id).flatMap((g) => g.listings.map((l) => ({ id: l.id, name: l.name, city: `in ${g.name}, ticking moves it here`, active: true })));
  const options = [...(plan?.listings.map((l) => ({ id: l.id, name: l.name, city: "", active: true })) ?? []), ...loose, ...elsewhere];
  const shown = options.filter((o) => !q.trim() || `${o.name} ${o.city}`.toLowerCase().includes(q.trim().toLowerCase()));
  const allShown = shown.length > 0 && shown.every((o) => picked.has(o.id));
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  async function save() {
    setBusy(true); setErr("");
    try {
      const body = { name, changeover, listingIds: [...picked], confirmSame: sure };
      if (plan) { await api(`/api/best-bookings/groups/${plan.id}`, { method: "PATCH", body }); onDone(); }
      else { const r = await api<{ id: string }>("/api/best-bookings/groups", { body }); onDone(r.id); }
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  async function remove() {
    if (!plan || !(await confirmBox("Ungroup these listings? The listings and their bookings stay as they are."))) return;
    setBusy(true);
    try { await api(`/api/best-bookings/groups/${plan.id}`, { method: "DELETE" }); onDone(); } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return createPortal(
    <div className="bk-veil" role="dialog" aria-modal="true" aria-label={plan ? `Edit ${plan.name}` : "New listing group"} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="bk-sheet">
        <div className="bk-sheet-h">
          <div className="grow"><span className="bk-kicker"><i />{plan ? "Edit listing group" : "New listing group"}</span>
            <h2>{plan ? plan.name : "Which listings are one home?"}</h2>
            <p>Tick every listing that is really this home. Only one guest can stay at a time.</p></div>
          <button className="bk-x" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="bk-fields">
          <label><span>Home name *</span><input type="text" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. London Bridge flat" autoFocus /></label>
          <label className="sm"><span>Cost per changeover</span><input type="text" inputMode="decimal" value={changeover} onChange={(e) => setChangeover(e.target.value)} placeholder="£ e.g. 80" /></label>
        </div>
        <p className="bk-hint">The changeover cost (cleaning, laundry) is taken off each stay, so one long stay can beat several short ones that pay a little more.</p>
        <div className="bk-pickbar">
          <input type="search" placeholder="Search your listings" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search listings" />
          <button className="linkish" disabled={!shown.length} onClick={() => { const n = new Set(picked); shown.forEach((o) => (allShown ? n.delete(o.id) : n.add(o.id))); setPicked(n); }}>{allShown ? "Untick these" : "Tick all shown"}</button>
        </div>
        <div className="bk-picks">
          {shown.map((o) => (
            <label key={o.id} className={picked.has(o.id) ? "on" : ""}>
              <input type="checkbox" checked={picked.has(o.id)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(o.id); else n.delete(o.id); setPicked(n); }} />
              <span className="bk-tick" aria-hidden="true">✓</span>
              <span className="grow"><b>{o.name}</b>{o.city && <small> · {o.city}</small>}</span>
            </label>
          ))}
          {shown.length === 0 && <p className="muted small">{q ? "No listings match." : "No other listings to add. Listings switched off in Integrations don't show here."}</p>}
        </div>
        {picked.size > 1 && <label className="bk-confirm">
          <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
          <span><b>These listings are the same home.</b> Only one guest can stay at a time, and they share one address.
            <small>Each extra listing is then {gbp(DUPLICATE_PENCE / 100)} a month instead of your full package price. TrustiHost checks this automatically (same nights booked, postcode, map position and bedrooms). Each listing needs a postcode. If they turn out to be separate homes, they&apos;re billed as separate homes and TrustiHost may charge the difference back to when you grouped them.</small></span>
        </label>}
        {err && <p className="callout">{err}</p>}
        <div className="bk-sheet-f">
          {plan ? <button className="linkish danger" onClick={remove} disabled={busy}>Ungroup</button> : <span className="bk-count">{plural(picked.size, "listing")} ticked</span>}
          <button className="bk-cta" disabled={busy || !name.trim() || picked.size === 0 || (picked.size > 1 && !sure)} onClick={save}>{busy ? "Saving…" : plan ? "Save group" : "Create group & plan"}</button>
        </div>
      </section>
    </div>
  , document.body);
}
