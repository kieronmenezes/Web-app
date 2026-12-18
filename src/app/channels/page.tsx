"use client";
import SafeImg from "@/components/SafeImg";
import BookingEdit, { PaymentFields, money, type Pay } from "@/components/BookingEdit";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import StaffGate, { type Me } from "@/components/StaffGate";
import { Ic } from "@/components/AppShell";
import { api, ago } from "@/components/client";
import { PLATFORMS, SOURCE_COLORS } from "@/lib/channels-client";

type Feed = { id: string; property_id: string; channel: string; url: string; last_synced_at: string | null; last_status: string | null; last_error: string | null; event_count: number };
type Prop = { id: string; name: string; city: string; active: boolean; tags?: string[]; fromRepull?: boolean; cover: string | null; exportLinks: { channel: string; url: string }[]; feeds: Feed[] };
type Booking = { id: string; property_id: string; channel: string; source: string; check_in: string; check_out: string; kind: string; guest_name: string | null; guests: number | null; total: string | null; currency: string | null; monthly?: string | null; note: string | null; conflict: boolean; site_block?: boolean };
type Overview = { from: string; days: number; properties: Prop[]; bookings: Booking[]; rates: Record<string, Rates>; dynamic?: string[]; dynamicPrices?: Record<string, Record<string, number>>; stats: { listings: number; connections: number; sites?: boolean; upcoming: number; conflicts: number; failing: number } };

type Rates = { base: number | null; weekend: number | null; minStay: number | null; currency: string; days: Record<string, { price: number | null; min: number | null; noIn?: boolean; noOut?: boolean; note?: string | null }> };
const SYM: Record<string, string> = { GBP: "£", EUR: "€", USD: "$" };
// The calendar loads LEAD days before the date it opens on, then more (MORE at a time) as you scroll either way, up to MAX.
const LEAD = 14, SPAN = 70, MORE = 42, MAX = 280, STEP = 14;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const diff = (a: string, b: string) => Math.round((new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / 86400000);
const nice = (s: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) => new Date(s + "T00:00:00Z").toLocaleDateString("en-GB", { ...opts, timeZone: "UTC" });
const colorOf = (b: { channel: string }) => b.channel === "direct" ? "#483283" : PLATFORMS.find((p) => p.key === b.channel)?.color ?? SOURCE_COLORS[b.channel] ?? "#7a6a9b";
const channelName = (k: string) => PLATFORMS.find((p) => p.key === k)?.name ?? ({ direct: "Direct", plumguide: "Plum Guide" } as Record<string, string>)[k] ?? k;
const LETTER: Record<string, string> = { airbnb: "A", booking: "B", vrbo: "V", expedia: "E", google: "G", direct: "D", plumguide: "P" };
const TILE = ["#1a1430", "#362768", "#8a6d2b", "#362768", "#433a5e", "#7a3b2e", "#3d345a"];
const tileColor = (s: string) => TILE[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % TILE.length];
const initials = (s: string) => s.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "•";
const todayIso = () => iso(new Date());
/** Each booking site's own web address, for its real logo. */
const OTA_DOMAIN: Record<string, string> = { airbnb: "airbnb.com", booking: "booking.com", vrbo: "vrbo.com", expedia: "expedia.com", google: "calendar.google.com", plumguide: "plumguide.com" };

/** The booking site's real logo (direct bookings get TrustiHost's own mark). Falls back to a coloured letter. */
function Ota({ k, size = 22 }: { k: string; size?: number }) {
  const [bad, setBad] = useState(false);
  const d = OTA_DOMAIN[k];
  if (k === "direct") return <span className="mc-ota direct" style={{ width: size, height: size }} title="Direct booking" aria-label="Direct booking">
    <svg viewBox="0 0 24 24" width={size * 0.62} height={size * 0.62} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5" /></svg></span>;
  if (d && !bad) return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="mc-ota" src={`https://www.google.com/s2/favicons?domain=${d}&sz=64`} width={size} height={size} alt={channelName(k)} title={channelName(k)} loading="lazy"
      onError={() => setBad(true)} onLoad={(e) => { if (e.currentTarget.naturalWidth <= 16) setBad(true); }} />
  );
  return <span className="mc-ota txt" style={{ width: size, height: size, background: colorOf({ channel: k }) }} title={channelName(k)}>{LETTER[k] ?? "•"}</span>;
}
const covers = (b: Booking, d: string) => b.check_in <= d && d < b.check_out;

type Where = { propertyId: string; name: string; nights: number; first: string };
type SyncResult = { synced: number; sites: { imported: number; blocked: number; where?: Where[] } | null; sitesError: string | null };
function syncText(r: SyncResult) {
  const bits: string[] = [];
  if (r.sites) bits.push(r.sites.blocked ? `Booking sites read just now: ${r.sites.blocked} closed night${r.sites.blocked === 1 ? "" : "s"} added to the calendar as Blocked.` : "Booking sites read just now: no closed nights to add.");
  if (r.sitesError) bits.push(`Couldn't read the booking sites: ${r.sitesError}`);
  if (r.synced) bits.push(`${r.synced} calendar link${r.synced === 1 ? "" : "s"} synced.`);
  return bits.join(" ") || "Up to date.";
}

export default function ChannelsPage() {
  return <StaffGate>{(me) => <main className="mc-page"><Suspense fallback={<p className="muted">Loading your calendar…</p>}><ChannelManager me={me} /></Suspense></main>}</StaffGate>;
}

function ChannelManager({ me }: { me: Me }) {
  const router = useRouter();
  const sp = useSearchParams();
  const view = sp.get("view") === "connections" ? "connections" : "calendar";
  const setView = (v: string) => router.replace(v === "calendar" ? "/channels" : `/channels?view=${v}`, { scroll: false });
  // `from` + `span` is the stretch of days loaded; `jump` is the day to show first (Today, a picked date, the arrows).
  const [from, setFromRaw] = useState(() => addDays(todayIso(), -1 - LEAD));
  const [span, setSpan] = useState(SPAN);
  const [jump, setJump] = useState<{ day: string; n: number }>(() => ({ day: addDays(todayIso(), -1), n: 0 }));
  const [seen, setSeen] = useState(() => addDays(todayIso(), -1));
  const setFrom = (day: string) => { setFromRaw(addDays(day, -LEAD)); setSpan(SPAN); setJump((j) => ({ day, n: j.n + 1 })); setSeen(day); };
  const extending = useRef(false);
  const extend = useCallback((dir: "left" | "right") => {
    if (extending.current) return;
    extending.current = true;
    if (dir === "right") {
      // Past the most it keeps, drop days from the start as more are added at the end.
      if (span + MORE > MAX) setFromRaw((f) => addDays(f, MORE)); else setSpan((n) => n + MORE);
    } else { setFromRaw((f) => addDays(f, -MORE)); setSpan((n) => Math.min(MAX, n + MORE)); }
  }, [span]);
  const [data, setData] = useState<Overview | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [adding, setAdding] = useState<{ propertyId?: string; checkIn?: string; checkOut?: string } | null>(null);

  const load = useCallback(async () => {
    try { setData(await api<Overview>(`/api/channels/overview?from=${from}&days=${span}`)); setErr(""); }
    catch (e) { setErr((e as Error).message); }
    finally { extending.current = false; }
  }, [from, span]);
  useEffect(() => { load(); }, [load]);

  const [where, setWhere] = useState<Where[]>([]);
  async function run(label: string, fn: () => Promise<unknown>, done?: (r: unknown) => string) {
    setBusy(label); setMsg(""); setErr("");
    try { const r = await fn(); if (done) setMsg(done(r)); await load(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }

  if (!data && !err) return <p className="muted">Loading your calendar…</p>;
  if (!data) return <p className="callout">{err}</p>;
  const s = data.stats;
  const end = addDays(seen, STEP);
  const label = nice(seen, { month: "long" }) === nice(end, { month: "long" }) ? nice(seen, { month: "long", year: "numeric" })
    : seen.slice(0, 4) === end.slice(0, 4) ? `${nice(seen, { month: "short" })} – ${nice(end, { month: "short", year: "numeric" })}` : `${nice(seen, { month: "short", year: "numeric" })} – ${nice(end, { month: "short", year: "numeric" })}`;
  const alerts = s.conflicts + s.failing;

  return (<div className="mc">
    <div className="mc-top">
      <div className="mc-nav">
        <button className="mc-ib" aria-label="Earlier" onClick={() => setFrom(addDays(seen, -STEP))}><Ic n="chev" s={18} /></button>
        <h1>{label}</h1>
        <button className="mc-ib" aria-label="Later" onClick={() => setFrom(addDays(seen, STEP))}><Ic n="chev" s={18} /></button>
      </div>
      <button className="mc-btn" onClick={() => setFrom(addDays(todayIso(), -1))}>Today</button>
      <label className="mc-jump" title="Jump to a date"><svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
        <input type="date" aria-label="Jump to a date" value="" onChange={(e) => e.target.value && setFrom(addDays(e.target.value, -1))} /></label>
      <span className="grow" />
      {me.is_owner && <button className="mc-btn" disabled={!!busy || !(s.connections || s.sites)} onClick={() => run("sync", () => api<SyncResult>("/api/channels/sync", { body: {} }), (r) => { setWhere((r as SyncResult).sites?.where ?? []); return syncText(r as SyncResult); })}>{busy === "sync" ? "Syncing…" : "Sync now"}</button>}
      <div className="mc-seg" role="tablist" aria-label="View">
        <button role="tab" aria-selected={view === "calendar"} onClick={() => setView("calendar")} title="Calendar"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg><span>Calendar</span></button>
        {me.is_owner && <button role="tab" aria-selected={view === "connections"} onClick={() => setView("connections")} title="Booking site links (TrustiHost team only)"><Ic n="link" s={18} /><span>Site links</span>{alerts > 0 && <b className="mc-badge">{alerts}</b>}</button>}
      </div>
      <button className="mc-add" onClick={() => setAdding({})}>Add booking</button>
    </div>
    {s.conflicts > 0 && <p className="callout bad"><b>Double booking:</b> {s.conflicts} stays overlap on the same home. They&apos;re outlined in red. Cancel or move one on its booking site{me.is_admin ? <>, or let <Link href="/best-bookings"><b>Best bookings</b></Link> pick which to keep and pass the rest on</> : null}.</p>}
    {me.is_owner && s.failing > 0 && <p className="callout">{s.failing} booking site link{s.failing > 1 ? "s aren't" : " isn't"} syncing. <button className="linkish" onClick={() => setView("connections")}>See what went wrong</button></p>}
    {msg && <div className="callout ok mc-found"><p>{msg}</p>
      {where.length > 0 && <><p className="small">Tap a listing to jump to its first blocked night:</p><div className="mc-found-list">{where.map((w) => <button key={w.propertyId} type="button" onClick={() => setFrom(addDays(w.first, -1))}><b>{w.name}</b><small>{w.nights} night{w.nights === 1 ? "" : "s"} · from {nice(w.first, { day: "numeric", month: "short" })}</small></button>)}</div></>}</div>}
    {err && <p className="callout">{err}</p>}

    {data.properties.length === 0 ? (
      <><div className="empty">No listings yet. Connect your booking sites in <Link href="/staff/integrations">Integrations</Link>, or add listings on the <Link href="/staff/properties">Listings page</Link>.</div></>
    ) : view === "calendar" || !me.is_owner ? (
      <Timeline data={data} jump={jump} onSeen={setSeen} onExtend={extend} onAdd={setAdding} reload={load} admin={!!me.is_admin} />
    ) : (
      <Connections data={data} me={me} reload={load} />
    )}
    {adding && <Sheet title="Add a booking or block" onClose={() => setAdding(null)}><AddBooking props={data.properties} rates={data.rates} init={adding} onDone={() => { setAdding(null); load(); }} /></Sheet>}
  </div>);
}

function Sheet({ title, onClose, children, side }: { title: string; onClose: () => void; children: React.ReactNode; side?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className={`mc-sheet-wrap${side ? " side" : ""}`} onClick={side ? undefined : onClose}>
      <div className="mc-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="mc-sheet-head"><h2>{title}</h2><button className="mc-ib" onClick={onClose} aria-label="Close"><Ic n="close" s={18} /></button></div>
        {children}
      </div>
    </div>
  );
}

/* ---------------- calendar ---------------- */

function Timeline({ data, jump, onSeen, onExtend, onAdd, reload, admin }: { data: Overview; jump: { day: string; n: number }; onSeen: (d: string) => void; onExtend: (dir: "left" | "right") => void;
  onAdd: (a: { propertyId: string; checkIn: string; checkOut?: string }) => void; reload: () => void; admin?: boolean }) {
  // The days drawn are the ones loaded, so bookings always line up with them while more load.
  const from = data.from, DAYS = data.days;
  const gridRef = useRef<HTMLDivElement>(null);
  const cellW = () => (gridRef.current?.querySelector(".mc-day") as HTMLElement | null)?.offsetWidth || 84;
  // More days added at the start: keep the same days on screen (move the scroll along by the days added).
  const prevFrom = useRef(from);
  const doneJump = useRef(-1);
  useLayoutEffect(() => {
    const g = gridRef.current; if (!g) return;
    if (doneJump.current !== jump.n) {
      const i = diff(from, jump.day);
      if (i >= 0 && i < DAYS) { g.scrollLeft = i * cellW(); doneJump.current = jump.n; }
    } else if (prevFrom.current !== from) g.scrollLeft += diff(from, prevFrom.current) * cellW();
    prevFrom.current = from;
  }, [from, DAYS, jump]);
  const onScroll = () => {
    const g = gridRef.current; if (!g) return;
    const w = cellW();
    const i = Math.min(DAYS - 1, Math.max(0, Math.round(g.scrollLeft / w)));
    onSeen(addDays(from, i));
    if (g.scrollLeft + g.clientWidth > g.scrollWidth - 10 * w) onExtend("right");
    else if (g.scrollLeft < 7 * w && doneJump.current === jump.n) onExtend("left");
  };
  const [tag, setTagState] = useState("");
  const [tagEdit, setTagEdit] = useState<string | null>(null);
  useEffect(() => { try { setTagState(localStorage.getItem("mc:tag") || ""); } catch { /* ignore */ } }, []);
  const setTag = (t: string) => { setTagState(t); try { localStorage.setItem("mc:tag", t); } catch { /* ignore */ } };
  const allTags = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of data.properties) for (const t of p.tags ?? []) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [data.properties]);
  const activeTag = allTags.some(([t]) => t === tag) ? tag : "";
  const [sel, setSel] = useState<Booking | null>(null);
  // Nights chosen on one listing's row (tap a night, then tap another to make it a range): opens the nights panel.
  const [pickN, setPickN] = useState<{ pid: string; a: string; b: string } | null>(null);
  const tapNight = (pid: string, d: string) => {
    if (pickN && pickN.pid === pid && pickN.a === pickN.b && d !== pickN.a) setPickN({ pid, a: d < pickN.a ? d : pickN.a, b: d < pickN.a ? pickN.a : d });
    else setPickN({ pid, a: d, b: d });
  };
  const [q, setQ] = useState("");
  const [narrow, setNarrow] = useState(false);
  const [only, setOnly] = useState<"all" | "booked" | "free">("all");
  const [menu, setMenu] = useState(false);
  const [zoom, setZoom] = useState<"comfy" | "compact">("comfy");
  useEffect(() => { try { if (localStorage.getItem("mc:zoom") === "compact") setZoom("compact"); } catch { /* ignore */ } }, []);
  const pickZoom = (z: "comfy" | "compact") => { setZoom(z); try { localStorage.setItem("mc:zoom", z); } catch { /* ignore */ } };
  const today = todayIso();
  const tIdx = diff(from, today);
  const dates = useMemo(() => Array.from({ length: DAYS }, (_, i) => addDays(from, i)), [from, DAYS]);
  const used = new Set(data.bookings.map((b) => b.channel));
  const byProp = useMemo(() => {
    const m = new Map<string, Booking[]>();
    for (const b of data.bookings) { if (!m.has(b.property_id)) m.set(b.property_id, []); m.get(b.property_id)!.push(b); }
    return m;
  }, [data.bookings]);
  const props = data.properties.filter((p) => {
    if (q.trim() && !`${p.name} ${p.city}`.toLowerCase().includes(q.trim().toLowerCase())) return false;
    if (activeTag && !(p.tags ?? []).includes(activeTag)) return false;
    const booked = (byProp.get(p.id) ?? []).some((b) => b.kind === "booking");
    return only === "all" || (only === "booked" ? booked : !booked);
  });

  // Today at a glance, and how full the weeks on screen are.
  const stays = data.bookings.filter((b) => b.kind === "booking");
  const arriving = stays.filter((b) => b.check_in === today), leaving = stays.filter((b) => b.check_out === today);
  const staying = stays.filter((b) => b.check_in < today && today < b.check_out);
  const shown = new Set(props.map((p) => p.id));
  // How full the next 6 weeks are (whatever stretch of days is loaded for scrolling).
  const next6 = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(today, i)), [today]);
  const nightsBooked = next6.reduce((n, d) => n + stays.filter((b) => shown.has(b.property_id) && covers(b, d)).length, 0);
  const occ = props.length ? Math.round((nightsBooked / (props.length * 42)) * 100) : 0;
  const takenOn = (d: string) => new Set(data.bookings.filter((b) => shown.has(b.property_id) && covers(b, d)).map((b) => b.property_id)).size;

  return (<>
    <div className="mc-glance">
      <div className="mc-g"><span className="mc-g-dot in" /><b>{arriving.length}</b><span>arriving today</span></div>
      <div className="mc-g"><span className="mc-g-dot out" /><b>{leaving.length}</b><span>leaving today</span></div>
      <div className="mc-g"><span className="mc-g-dot stay" /><b>{staying.length}</b><span>staying tonight</span></div>
      <div className="mc-g wide"><b>{occ}%</b><span>booked over the next 6 weeks</span><span className="mc-occ" aria-hidden="true"><i style={{ width: `${occ}%` }} /></span></div>
      <div className="mc-zoom" role="group" aria-label="Day size">
        <button aria-pressed={zoom === "comfy"} onClick={() => pickZoom("comfy")}>Detailed</button>
        <button aria-pressed={zoom === "compact"} onClick={() => pickZoom("compact")}>More days</button>
      </div>
    </div>
    {(allTags.length > 0 || admin) && <div className="mc-tags" role="group" aria-label="Show listings with tag">
      {allTags.length > 0 && <button aria-pressed={!activeTag} onClick={() => setTag("")}>All<span>{data.properties.length}</span></button>}
      {allTags.map(([t, n]) => <button key={t} aria-pressed={activeTag === t} onClick={() => setTag(activeTag === t ? "" : t)}>{t}<span>{n}</span></button>)}
      {admin && <button className="mc-tag-edit" onClick={() => setTagEdit(activeTag || "")}>{allTags.length ? (activeTag ? "Edit tag" : "+ Tag") : "+ Add a tag"}</button>}
    </div>}
    {tagEdit !== null && <Sheet title={tagEdit ? `Tag: ${tagEdit}` : "New tag"} onClose={() => setTagEdit(null)}><TagEditor tag={tagEdit} props={data.properties} onDone={(t) => { setTagEdit(null); if (t !== undefined) setTag(t); reload(); }} /></Sheet>}
    <div ref={gridRef} onScroll={onScroll} className={`mc-grid${narrow ? " narrow" : ""}${zoom === "compact" ? " compact" : ""}`} style={{ ["--days" as string]: DAYS }}>
      <div className="mc-corner">
        <div className="mc-corner-top">
          <b>{data.properties.length} listing{data.properties.length === 1 ? "" : "s"}</b>
          <button className="mc-ib sm" onClick={() => setNarrow(!narrow)} aria-label={narrow ? "Show home names" : "Hide home names"} title={narrow ? "Show home names" : "Hide home names"}><Ic n={narrow ? "expand" : "collapse"} s={17} /></button>
        </div>
        <div className="mc-corner-tools">
          <label className="mc-find"><Ic n="search" s={16} /><input type="search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search homes" /></label>
          <div className="mc-fwrap">
            <button className={`mc-ib sm${only !== "all" ? " on" : ""}`} onClick={() => setMenu(!menu)} aria-label="Filter homes" aria-expanded={menu} title="Filter homes"><svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M4 6h16M7 12h10M10 18h4" /></svg></button>
            {menu && <div className="mc-menu" role="menu">
              {([["all", "All homes"], ["booked", "Booked in these weeks"], ["free", "Free in these weeks"]] as const).map(([k, l]) => (
                <button key={k} role="menuitemradio" aria-checked={only === k} onClick={() => { setOnly(k); setMenu(false); }}>{l}</button>))}
            </div>}
          </div>
        </div>
      </div>
      {dates.map((d, i) => {
        const wd = new Date(d + "T00:00:00Z").getUTCDay();
        const free = props.length - takenOn(d);
        return <div key={d} className={`mc-day${d === today ? " today" : ""}${wd === 0 || wd === 6 ? " we" : ""}${i === 0 || d.endsWith("-01") ? " m" : ""}`}>
          {(i === 0 || d.endsWith("-01")) && <small>{nice(d, { month: "short" })}</small>}
          <span className="mc-wd">{nice(d, { weekday: "short" })}</span>
          <b className="mc-dn">{Number(d.slice(8))}</b>
          <em className={`mc-free-n${free === 0 ? " full" : ""}`} title={`${free} of ${props.length} free`}>{free === 0 ? "Full" : `${free} free`}</em>
        </div>;
      })}
      {props.map((p) => {
        const mine = byProp.get(p.id) ?? [];
        return [
          <div key={p.id + "n"} className="mc-name" title={p.name}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {(() => { const fb = <span className="mc-thumb" style={{ background: tileColor(p.name) }} aria-hidden="true">{initials(p.name)}</span>; return p.cover ? <SafeImg className="mc-thumb" src={p.cover} width={160} fallback={fb} /> : fb; })()}
            <span className="mc-nm"><b>{p.name}</b>
              {(() => { const ch = [...new Set([...p.feeds.map((f) => f.channel), ...mine.map((b) => b.channel)])].filter((c) => c !== "other");
                return ch.length ? <span className="mc-otas">{ch.slice(0, 5).map((c) => <Ota key={c} k={c} size={16} />)}</span> : <small>{p.fromRepull ? "Connected booking site" : "No sites linked"}</small>; })()}</span>
            <Link href={`/staff/properties/${p.id}?s=calendar`} className="mc-go" aria-label={`Open ${p.name}`}><Ic n="chev" s={16} /></Link>
          </div>,
          <div key={p.id + "r"} className="mc-track" title="Click a free day to add a booking or block"
            onClick={(e) => {
              if (e.target !== e.currentTarget) return;
              const r = e.currentTarget.getBoundingClientRect();
              const i = Math.floor(((e.clientX - r.left) / r.width) * DAYS);
              if (i >= 0 && i < DAYS) tapNight(p.id, dates[i]);
            }}>
            <FreeNights rates={data.rates?.[p.id]} dyn={data.dynamicPrices?.[p.id]} bookings={mine} dates={dates} />
            {pickN?.pid === p.id && (() => { const st = Math.max(diff(from, pickN.a), 0), en = Math.min(diff(from, pickN.b) + 1, DAYS); return en > st ? <span className="mc-pick" style={{ left: `calc(var(--cell) * ${st})`, width: `calc(var(--cell) * ${en - st})` }} aria-hidden="true" /> : null; })()}
            {tIdx >= 0 && tIdx < DAYS && <span className="mc-today" style={{ left: `calc(var(--cell) * ${tIdx})` }} aria-hidden="true" />}
            {mine.map((b) => {
              const start = Math.max(diff(from, b.check_in) + 0.5, 0), stop = Math.min(diff(from, b.check_out) + 0.5, DAYS);
              if (stop <= 0 || start >= DAYS) return null;
              const blocked = b.kind === "blocked";
              const name = blocked ? "Blocked" : b.guest_name || channelName(b.channel);
              const nights = diff(b.check_in, b.check_out);
              return (
                <button key={b.id} className={`mc-bar${blocked ? " blocked" : ""}${b.conflict ? " conflict" : ""}${sel?.id === b.id ? " sel" : ""}${start === 0 ? " cut-l" : ""}${stop === DAYS ? " cut-r" : ""}`}
                  style={{ left: `calc(var(--cell) * ${start} + 2px)`, width: `calc(var(--cell) * ${stop - start} - 4px)`, ["--c" as string]: blocked ? undefined : colorOf(b) }}
                  onClick={() => setSel(b)} title={`${channelName(b.channel)} · ${name} · ${nice(b.check_in)} – ${nice(b.check_out)}`}>
                  {!blocked && <Ota k={b.channel} size={zoom === "compact" ? 18 : 24} />}
                  <span className="mc-bt"><b>{b.conflict && "⚠ "}{name}</b>{!blocked && <small>{b.monthly ? `${money(b.monthly, b.currency).replace(/\.00$/, "")}/mo` : `${nights} night${nights === 1 ? "" : "s"}`}{b.guests ? ` · ${b.guests} guest${b.guests === 1 ? "" : "s"}` : ""}{b.total && !b.monthly ? ` · ${money(b.total, b.currency).replace(/\.00$/, "")}` : ""}</small>}{blocked && <small>{b.note || "Not bookable"}</small>}</span>
                </button>
              );
            })}
          </div>,
        ];
      })}
      {props.length === 0 && <p className="muted small mc-none">No homes match.</p>}
    </div>
    <div className="mc-legend small">
      {[...PLATFORMS.filter((p) => used.has(p.key)).map((p) => [p.key, p.name] as const), ...(["direct", "plumguide"] as const).filter((k) => used.has(k)).map((k) => [k, channelName(k)] as const)].map(([k, n]) => (
        <span key={k}><Ota k={k} size={16} />{n}</span>
      ))}
      <span><i className="blocked" />Blocked</span>
      <span><i className="clash" />Double booking</span>
      <span className="muted">Tap a booking for details. Tap a night (then another for a range) to change price, minimum stay, check-in rules or block it.</span>
    </div>
    {pickN && (() => { const p = data.properties.find((x) => x.id === pickN.pid); return p ? <Sheet side title={p.name} onClose={() => setPickN(null)}>
      <NightsEditor key={pickN.pid} p={p} range={pickN} setRange={(a, b) => setPickN({ pid: p.id, a, b })} rates={data.rates?.[p.id]} dyn={data.dynamicPrices?.[p.id]} bookings={byProp.get(p.id) ?? []}
        onAddBooking={() => { onAdd({ propertyId: p.id, checkIn: pickN.a, checkOut: addDays(pickN.b, 1) }); setPickN(null); }} onSaved={reload} />
    </Sheet> : null; })()}
    {sel && <Sheet title={sel.kind === "blocked" ? "Blocked dates" : sel.guest_name || "Booking"} onClose={() => setSel(null)}><BookingDetail key={sel.id} b={sel} prop={data.properties.find((p) => p.id === sel.property_id)} currency={data.rates?.[sel.property_id]?.currency} onDeleted={() => { setSel(null); reload(); }} onChanged={reload} /></Sheet>}
  </>);
}

/** Price and minimum stay shown on each free night, like a booking site's calendar. */
function FreeNights({ rates, dyn, bookings, dates }: { rates?: Rates; dyn?: Record<string, number>; bookings: Booking[]; dates: string[] }) {
  if (!rates) return null;
  const taken = new Set<string>();
  for (const b of bookings) for (let d = b.check_in; d < b.check_out; d = addDays(d, 1)) { if (d > dates[dates.length - 1]) break; taken.add(d); }
  const sym = SYM[rates.currency] ?? "";
  return <>{dates.map((d, i) => {
    if (taken.has(d)) return null;
    const own = rates.days[d];
    const wd = new Date(d + "T00:00:00Z").getUTCDay();
    const price = dyn ? (dyn[d] ?? null) : own?.price ?? ((wd === 5 || wd === 6) && rates.weekend ? rates.weekend : rates.base);
    const min = own?.min ?? rates.minStay;
    if (price === null && min === null) return null;
    return <span key={d} className={`mc-free${own?.price != null || dyn ? " own" : ""}${own?.noIn || own?.noOut ? " rule" : ""}`} title={own?.note ?? undefined} style={{ left: `calc(var(--cell) * ${i})` }} aria-hidden="true">
      {price !== null && <b>{sym}{Math.round(price)}</b>}{min !== null && <small>☾ {min}</small>}
    </span>;
  })}</>;
}

type Insight = { comps: { median: number; low: number; high: number; homes: number; radiusKm: number } | null; avgRate: number | null };
/** The nights panel: open or block, check-in / check-out rules, price, minimum stay and notes for the chosen nights. */
function NightsEditor({ p, range, setRange, rates, dyn, bookings, onAddBooking, onSaved }: { p: Prop; range: { a: string; b: string }; setRange: (a: string, b: string) => void; rates?: Rates; dyn?: Record<string, number>;
  bookings: Booking[]; onAddBooking: () => void; onSaved: () => void }) {
  const nightsList = useMemo(() => { const out: string[] = []; for (let d = range.a; d <= range.b && out.length < 366; d = addDays(d, 1)) out.push(d); return out; }, [range.a, range.b]);
  const on = (d: string) => bookings.filter((b) => b.check_in <= d && d < b.check_out);
  const guestNights = nightsList.filter((d) => on(d).some((b) => b.kind === "booking"));
  const blocks = bookings.filter((b) => b.kind === "blocked" && b.check_in <= range.b && b.check_out > range.a);
  const allBlocked = nightsList.every((d) => on(d).some((b) => b.kind === "blocked"));
  const day = (d: string) => rates?.days[d];
  const same = <T,>(f: (d: string) => T) => { const v = nightsList.map(f); return v.every((x) => x === v[0]) ? v[0] : undefined; };
  const sym = SYM[rates?.currency ?? "GBP"] ?? "£";
  const stdPrice = (d: string) => { const wd = new Date(d + "T00:00:00Z").getUTCDay(); return (wd === 5 || wd === 6) && rates?.weekend ? rates.weekend : rates?.base ?? null; };
  const curPrice = (d: string) => dyn ? dyn[d] ?? null : day(d)?.price ?? stdPrice(d);
  const handSet = nightsList.some((d) => day(d)?.price != null);
  const init = useMemo(() => ({
    blocked: allBlocked, noIn: !!same((d) => !!day(d)?.noIn), noOut: !!same((d) => !!day(d)?.noOut),
    price: same(curPrice) ?? null, min: same((d) => day(d)?.min ?? rates?.minStay ?? null) ?? null, note: same((d) => day(d)?.note ?? "") ?? "",
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [range.a, range.b, rates, bookings, dyn]);
  const [f, setF] = useState({ blocked: init.blocked, noIn: init.noIn, noOut: init.noOut, price: "", min: "", note: init.note, resetPrice: false, resetMin: false });
  useEffect(() => { setF({ blocked: init.blocked, noIn: init.noIn, noOut: init.noOut, price: "", min: "", note: init.note, resetPrice: false, resetMin: false }); setMsg(""); setErr(""); }, [init]);
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState(""), [err, setErr] = useState("");
  const [ins, setIns] = useState<Insight | null>(null), [why, setWhy] = useState(false);
  useEffect(() => { api<Insight>(`/api/pricing/${p.id}/insight`).then(setIns).catch(() => {}); }, [p.id]);
  const shownPrice = f.resetPrice ? stdPrice(range.a) : f.price ? Number(f.price) : init.price;
  const verdict = ins?.comps && shownPrice ? (shownPrice > ins.comps.high ? "over" : shownPrice < ins.comps.low ? "under" : "good") : null;
  const priceSource = dyn ? "Dynamic Pricing" : handSet ? "set by hand" : "standard price";

  const save = async () => {
    setBusy(true); setErr(""); setMsg("");
    const notes: string[] = [];
    try {
      const body: Record<string, unknown> = { from: range.a, to: range.b };
      if (!dyn && (f.resetPrice || f.price)) body.price = f.resetPrice ? null : Number(f.price);
      if (f.resetMin || f.min) body.minStay = f.resetMin ? null : Number(f.min);
      if (f.noIn !== init.noIn) body.noCheckin = f.noIn;
      if (f.noOut !== init.noOut) body.noCheckout = f.noOut;
      if (f.note !== init.note) body.note = f.note || null;
      if (Object.keys(body).length > 2) {
        const r = await api<{ sent?: number; note?: string | null }>(`/api/staff/properties/${p.id}/days`, { method: "PUT", body });
        if (r.note) notes.push(r.note); else if (r.sent) notes.push("Price sent to your booking sites.");
      }
      if (f.blocked && !init.blocked) {
        // Block the free nights (a run at a time, so stays already there aren't overlapped).
        let runStart: string | null = null;
        const problems: string[] = []; let airOpen = 0, checked = false;
        const flush = async (end: string) => {
          if (!runStart) return;
          const r = await api<{ sitesError?: string | null; airbnbOff?: string[] | null }>("/api/channels/bookings", { body: { propertyId: p.id, kind: "blocked", checkIn: runStart, checkOut: end, note: f.note || "" } });
          if (r.sitesError) problems.push(r.sitesError);
          if (r.airbnbOff) { checked = true; airOpen += r.airbnbOff.length; }
          runStart = null;
        };
        for (const d of nightsList) { if (on(d).length) await flush(d); else runStart ??= d; }
        await flush(addDays(range.b, 1));
        if (problems.length) setErr(`Blocked in TrustiHost, but the booking sites didn't take it: ${siteError(problems[0])}`);
        else if (airOpen) notes.push(`Blocked and sent. Airbnb still shows ${airOpen} night${airOpen === 1 ? "" : "s"} open; it can take a few minutes. If it stays open, tell us and we'll fix it.`);
        else notes.push(checked ? "Blocked, and confirmed closed on Airbnb." : "Blocked on every linked booking site.");
      }
      if (!f.blocked && blocks.length) {
        for (const b of blocks) {
          const r = await api<{ site: boolean; airbnb: string | null; airbnbError: string | null; stillClosed: string[] | null }>(`/api/channels/bookings/${b.id}/unblock`, { method: "POST", body: { from: range.a < b.check_in ? b.check_in : range.a, to: addDays(range.b, 1) > b.check_out ? b.check_out : addDays(range.b, 1) } });
          if (r.airbnb === "failed" || (!r.site && r.airbnbError)) notes.push(`Airbnb didn't accept opening the nights: ${r.airbnbError}`);
          else if (r.stillClosed?.length) notes.push(`Airbnb still shows ${r.stillClosed.length} night${r.stillClosed.length === 1 ? "" : "s"} closed; it can take a few minutes.`);
        }
        if (!notes.length) notes.push("Opened on your booking sites, and confirmed on Airbnb where it could be checked.");
      }
      setMsg(notes.join(" ") || "Saved.");
      onSaved();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="ne">
      <div className="ne-dates">
        <label><small>From night</small><input type="date" value={range.a} onChange={(e) => e.target.value && setRange(e.target.value, e.target.value > range.b ? e.target.value : range.b)} /></label>
        <span>{nightsList.length} night{nightsList.length === 1 ? "" : "s"}</span>
        <label><small>To night</small><input type="date" value={range.b} min={range.a} onChange={(e) => e.target.value && setRange(range.a, e.target.value)} /></label>
      </div>
      {guestNights.length > 0 && <p className="callout small">{guestNights.length} of these nights {guestNights.length === 1 ? "is" : "are"} booked by a guest: blocking leaves {guestNights.length === 1 ? "it" : "them"} as they are.</p>}

      <div className="ne-seg" role="group" aria-label="Open or blocked">
        <button type="button" aria-pressed={!f.blocked} onClick={() => setF({ ...f, blocked: false })}>Open</button>
        <button type="button" aria-pressed={f.blocked} onClick={() => setF({ ...f, blocked: true })}>Blocked</button>
      </div>
      {blocks.length > 0 && <p className="ne-src">{blocks.some((b) => b.site_block) ? "Closed on the booking site" : blocks.some((b) => b.source === "manual") ? "Blocked in TrustiHost" : "Blocked"}</p>}

      <div className="ne-rows">
        <label className="ne-tog"><span>Check-in allowed</span><input type="checkbox" checked={!f.noIn} onChange={(e) => setF({ ...f, noIn: !e.target.checked })} /><i aria-hidden="true" /></label>
        <label className="ne-tog"><span>Check-out allowed</span><input type="checkbox" checked={!f.noOut} onChange={(e) => setF({ ...f, noOut: !e.target.checked })} /><i aria-hidden="true" /></label>
      </div>

      <div className="ne-field">
        <div className="ne-lab"><b>Price</b><small>{priceSource}</small>{!dyn && (handSet || f.price) && <button type="button" className="ne-link" onClick={() => setF({ ...f, price: "", resetPrice: true })}>Reset to standard</button>}</div>
        <div className="ne-in"><span>{rates?.currency ?? "GBP"}</span><input type="number" min={0} inputMode="decimal" disabled={!!dyn} value={f.resetPrice ? "" : f.price}
          placeholder={f.resetPrice ? String(stdPrice(range.a) ?? "Standard price") : init.price != null ? String(Math.round(init.price)) : "Different prices"} onChange={(e) => setF({ ...f, price: e.target.value, resetPrice: false })} /></div>
        {dyn && <p className="muted small">Dynamic Pricing sets this listing&apos;s prices. <Link href="/dynamic-pricing">Turn it off</Link> to set them by hand.</p>}
        {verdict && <div className="ne-check"><span>{verdict === "good" ? "Your price looks good 👍" : verdict === "over" ? <>You may be <b className="bad">overpriced</b></> : <>You may be <b className="bad">underpriced</b></>}</span><button type="button" className="ne-link" onClick={() => setWhy(!why)}>{why ? "Hide" : "Show why"}</button></div>}
        {why && ins?.comps && <p className="muted small">{ins.comps.homes} similar homes within {ins.comps.radiusKm} km usually charge {sym}{Math.round(ins.comps.low)}–{sym}{Math.round(ins.comps.high)} a night (middle {sym}{Math.round(ins.comps.median)}).{ins.avgRate ? ` Your guests have paid ${sym}${Math.round(ins.avgRate)} a night on average.` : ""}</p>}
      </div>

      <div className="ne-field">
        <div className="ne-lab"><b>Minimum length of stay</b><small>{nightsList.some((d) => day(d)?.min != null) ? "set by hand" : "standard"}</small>{(nightsList.some((d) => day(d)?.min != null) || f.min) && <button type="button" className="ne-link" onClick={() => setF({ ...f, min: "", resetMin: true })}>Reset to standard</button>}</div>
        <div className="ne-in"><input type="number" min={1} max={365} inputMode="numeric" value={f.resetMin ? "" : f.min} placeholder={f.resetMin ? String(rates?.minStay ?? "Standard") : init.min != null ? String(init.min) : "Different"} onChange={(e) => setF({ ...f, min: e.target.value, resetMin: false })} /><span>nights</span></div>
      </div>

      <div className="ne-field"><div className="ne-lab"><b>Notes</b><small>only you see these</small></div>
        <textarea rows={3} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. Deep clean booked, owner visiting" /></div>

      {err && <p className="callout">{err}</p>}
      {msg && <p className="callout ok">✓ {msg}</p>}
      <div className="ne-foot">
        <button type="button" className="btn" onClick={onAddBooking}>Add booking</button>
        <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </div>
  );
}

function BookingDetail({ b: initial, prop, currency, onDeleted, onChanged }: { b: Booking; prop?: Prop; currency?: string; onDeleted: () => void; onChanged: () => void }) {
  const [err, setErr] = useState("");
  const [b, setB] = useState(initial);
  const [editing, setEditing] = useState(false);
  if (editing) return <BookingEdit b={b} defaultCurrency={currency} onCancel={() => setEditing(false)} onSaved={(v) => { setB({ ...b, ...v }); setEditing(false); onChanged(); }} />;
  const nights = diff(b.check_in, b.check_out);
  return (
    <div className="field" style={{ gap: 12 }}>
      {b.conflict && <p className="callout bad">This stay overlaps another booking on the same home.</p>}
      {b.kind !== "blocked" && <div className="mc-bd-head" style={{ ["--c" as string]: colorOf(b) }}>
        <Ota k={b.channel} size={40} />
        <div className="grow"><b>{channelName(b.channel)}</b><span className="muted small">{prop?.name}{b.source === "repull" ? "" : b.source === "manual" ? " · added in TrustiHost" : " · calendar link"}</span></div>
        {b.total && !b.monthly ? <b className="mc-bd-total">{money(b.total, b.currency)}</b> : null}
      </div>}
      <div className="mc-bd-dates">
        <div><small>Check-in</small><b>{nice(b.check_in, { weekday: "short", day: "numeric", month: "short" })}</b></div>
        <span className="mc-bd-n">{nights} night{nights === 1 ? "" : "s"}</span>
        <div><small>Check-out</small><b>{nice(b.check_out, { weekday: "short", day: "numeric", month: "short" })}</b></div>
      </div>
      <dl className="facts">
        {b.kind === "blocked" ? <><dt>Listing</dt><dd>{prop?.name}</dd></> : null}
        {b.guests ? <><dt>Guests</dt><dd>{b.guests}</dd></> : null}
        {b.monthly ? <><dt>Rent</dt><dd>{money(b.monthly, b.currency)} a month · {money(b.total, b.currency)} in total</dd></>
          : b.total ? <><dt>{b.source === "manual" ? "Amount paid" : "Total"}</dt><dd>{money(b.total, b.currency)}</dd></> : null}
        {b.note ? <><dt>Notes</dt><dd style={{ whiteSpace: "pre-wrap" }}>{b.note.slice(0, 300)}</dd></> : null}
      </dl>
      {b.source === "ical" && <p className="muted small">This site only shares dates with TrustiHost, so guest names and prices aren&apos;t available here.</p>}
      {err && <p className="callout">{err}</p>}
      {b.kind === "blocked" && <Unblock b={b} siteName={channelName(b.channel)} onDone={onDeleted} />}
      {b.source === "manual" && b.kind === "booking" && <button className="btn small primary" style={{ alignSelf: "flex-start" }} onClick={() => setEditing(true)}>{b.total || b.monthly ? "Edit booking" : "Add amount paid"}</button>}
      {b.source === "manual" && b.kind === "booking" && <button className="btn small" style={{ alignSelf: "flex-start", color: "var(--red)" }} onClick={async () => {
        try { await api(`/api/channels/bookings/${b.id}`, { method: "DELETE" }); onDeleted(); } catch (e) { setErr((e as Error).message); }
      }}>Remove this booking</button>}
    </div>
  );
}

/** Unblock a whole block or just some of its nights. Blocks made on the booking site are opened there too. */
function Unblock({ b, siteName, onDone }: { b: Booking; siteName: string; onDone: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const first = b.site_block && b.check_in < today ? today : b.check_in;
  const [part, setPart] = useState(false);
  const [from, setFrom] = useState(first);
  const [to, setTo] = useState(b.check_out);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  if (b.source === "ical") return <p className="muted small">These dates come from {siteName}&apos;s calendar link. Unblock them on {siteName} and they&apos;ll open here at the next sync.</p>;
  if (b.source !== "manual" && !b.site_block) return <p className="muted small">This is an owner stay or hold made on {siteName}. Cancel it there and the dates will open here.</p>;
  if (b.check_out <= first) return null;
  const n = Math.max(0, diff(part ? from : first, part ? to : b.check_out));
  const go = async () => {
    setBusy(true); setErr("");
    try {
      const r = await api<{ opened: number; site: boolean; airbnb: "opened" | "not_on_airbnb" | "failed" | null; airbnbError: string | null; stillClosed: string[] | null }>(`/api/channels/bookings/${b.id}/unblock`, { method: "POST", body: part ? { from, to } : {} });
      const ns = `${r.opened} night${r.opened === 1 ? "" : "s"}`;
      if (!r.site && r.airbnbError) { setErr(`Unblocked in TrustiHost, but the booking sites didn't take it: ${siteError(r.airbnbError)}`); setDone("!"); return; }
      else if (!r.site && !r.stillClosed?.length) setDone(`${ns} unblocked and opened on your booking sites${r.stillClosed ? ", confirmed on Airbnb" : ""}.`);
      else if (r.airbnb === "failed") { setErr(`Opened in Repull, but Airbnb didn't accept it: ${r.airbnbError}`); return; }
      else if (r.stillClosed?.length) { setErr(`Sent to Airbnb, but Airbnb still shows ${r.stillClosed.length} of these nights closed (${r.stillClosed.slice(0, 5).map((d) => nice(d, { day: "numeric", month: "short" })).join(", ")}${r.stillClosed.length > 5 ? "…" : ""}). Airbnb can take a few minutes; check again shortly. If it stays closed, the night may be held by Airbnb (e.g. a reservation or a booking-window setting).`); setDone("!"); return; }
      else setDone(`${ns} opened on ${siteName}${r.airbnb === "opened" ? " and confirmed on Airbnb's calendar" : ""}.`);
      setTimeout(onDone, 1600);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (done === "!") return <div className="mc-unblock"><p className="callout">{err}</p><button className="btn small" style={{ alignSelf: "flex-start" }} onClick={onDone}>Close</button></div>;
  if (done) return <p className="callout ok">✓ {done}</p>;
  return (
    <div className="mc-unblock">
      <div className="seg" role="group" aria-label="Which nights"><button type="button" aria-pressed={!part} onClick={() => setPart(false)}>All nights</button><button type="button" aria-pressed={part} onClick={() => setPart(true)}>Some nights</button></div>
      {part && <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <div className="field" style={{ flex: "1 1 130px" }}><label htmlFor="ub-from">From night</label><input id="ub-from" type="date" value={from} min={first} max={addDays(b.check_out, -1)} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="field" style={{ flex: "1 1 130px" }}><label htmlFor="ub-to">Blocked again from</label><input id="ub-to" type="date" value={to} min={addDays(from, 1)} max={b.check_out} onChange={(e) => setTo(e.target.value)} /></div>
      </div>}
      {b.site_block && <p className="muted small">This was closed on {siteName}. Unblocking opens {n === 1 ? "this night" : `these ${n} nights`} on {siteName} so guests can book {n === 1 ? "it" : "them"}.</p>}
      {err && <p className="callout">{err}</p>}
      <button className="btn small primary" style={{ alignSelf: "flex-start" }} disabled={busy || n < 1} onClick={go}>{busy ? "Unblocking…" : `Unblock ${n} night${n === 1 ? "" : "s"}`}</button>
    </div>
  );
}

function AddBooking({ props, rates, init, onDone }: { props: Prop[]; rates?: Record<string, Rates>; init: { propertyId?: string; checkIn?: string; checkOut?: string }; onDone: () => void }) {
  const t = init.checkIn ?? todayIso();
  const pid = init.propertyId ?? props[0]?.id ?? "";
  const [f, setF] = useState({ propertyId: pid, kind: "booking", checkIn: t, checkOut: init.checkOut ?? addDays(t, 2), guestName: "", guests: "", payment: "once" as Pay["payment"], total: "", monthly: "", currency: rates?.[pid]?.currency || "GBP", note: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <form className="field" style={{ gap: 12 }} onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try { await api("/api/channels/bookings", { body: f }); onDone(); } catch (x) { setErr((x as Error).message); setBusy(false); }
    }}>
      <div className="seg" role="group" aria-label="Type" style={{ alignSelf: "flex-start" }}><button type="button" aria-pressed={f.kind === "booking"} onClick={() => setF({ ...f, kind: "booking" })}>Direct booking</button><button type="button" aria-pressed={f.kind === "blocked"} onClick={() => setF({ ...f, kind: "blocked" })}>Block dates</button></div>
      <div className="field"><label htmlFor="ab-p">Listing</label><select id="ab-p" value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value, currency: f.total ? f.currency : rates?.[e.target.value]?.currency || f.currency })}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
      <div className="row">
        <div className="field" style={{ flex: "1 1 140px" }}><label htmlFor="ab-in">Check-in</label><input id="ab-in" type="date" value={f.checkIn} onChange={(e) => setF({ ...f, checkIn: e.target.value, checkOut: f.checkOut <= e.target.value ? addDays(e.target.value, 1) : f.checkOut })} /></div>
        <div className="field" style={{ flex: "1 1 140px" }}><label htmlFor="ab-out">Check-out</label><input id="ab-out" type="date" value={f.checkOut} min={addDays(f.checkIn, 1)} onChange={(e) => setF({ ...f, checkOut: e.target.value })} /></div>
      </div>
      {f.kind === "booking" && <>
        <div className="row">
          <div className="field" style={{ flex: "2 1 180px" }}><label htmlFor="ab-g">Guest name</label><input id="ab-g" type="text" value={f.guestName} onChange={(e) => setF({ ...f, guestName: e.target.value })} /></div>
          <div className="field" style={{ flex: "1 1 90px" }}><label htmlFor="ab-gn">Guests <span className="muted">(optional)</span></label><input id="ab-gn" type="number" min={1} max={100} inputMode="numeric" value={f.guests} onChange={(e) => setF({ ...f, guests: e.target.value })} /></div>
        </div>
        <PaymentFields id="ab-t" v={f} onChange={(v) => setF({ ...f, ...v })} checkIn={f.checkIn} checkOut={f.checkOut} />
      </>}
      <div className="field"><label htmlFor="ab-n">Note <span className="muted">(optional)</span></label><input id="ab-n" type="text" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={f.kind === "blocked" ? "e.g. Owner stay, repairs" : "e.g. Booked by phone"} /></div>
      <p className="muted small">These dates are sent to every linked booking site through your TrustiHost calendar links, so they can&apos;t be booked twice. Sites usually pick changes up within a few hours.</p>
      {err && <p className="callout">{err}</p>}
      <button className="mc-add" style={{ alignSelf: "flex-start" }} disabled={busy || !f.propertyId}>{busy ? "Saving…" : f.kind === "blocked" ? "Block these dates" : "Add booking"}</button>
    </form>
  );
}

/* ---------------- connections ---------------- */

function Connections({ data, me, reload }: { data: Overview; me: Me; reload: () => void }) {
  useEffect(() => { const h = window.location.hash.slice(1); if (h) document.getElementById(h)?.scrollIntoView({ block: "start" }); }, []);
  return (
    <div className="list mc-conn" style={{ gap: 12 }}>
      {me.is_admin && <section className="panel rp"><div className="row"><div className="grow"><h3>Airbnb, Booking.com, Vrbo and more</h3><p className="muted small">Connect your booking site accounts in Integrations. Bookings, blocked dates and guest messages come in from there.</p></div><Link className="btn primary" href="/staff/integrations">Open Integrations</Link></div></section>}
      <AirbnbControl />
      <h3 className="mc-conn-h">Calendar links</h3>
      <p className="muted small">For sites not linked above. Each platform needs two links swapped: paste the platform&apos;s calendar link here so TrustiHost sees its bookings, and paste the TrustiHost link into the platform so it blocks dates booked elsewhere.</p>
      {data.properties.map((p) => <PropertyConnections key={p.id} p={p} me={me} reload={reload} />)}
    </div>
  );
}

type AirSync = { propertyId: string | null; name: string; category: string | null; writable: boolean | null; rid: string | null };
/** Airbnb's per-listing sync setting: when it's off, Airbnb ignores every calendar change from TrustiHost. */
function AirbnbControl() {
  const [r, setR] = useState<{ listings: AirSync[]; raw: string | null } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); setErr(""); try { setR(await api("/api/channels/airbnb-sync")); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const [fixing, setFixing] = useState(""), [fixMsg, setFixMsg] = useState("");
  const fix = async (rid: string) => {
    setFixing(rid); setErr(""); setFixMsg("");
    try {
      const next = await api<{ listings: AirSync[]; raw: string | null }>("/api/channels/airbnb-sync", { method: "POST", body: { rid } });
      setR(next);
      const still = next.listings.find((l) => l.rid === rid)?.writable === false;
      setFixMsg(still ? "Sent to Airbnb. It can take a few minutes to switch on: press Check again shortly." : "Connected: Airbnb now accepts calendar and price changes for this listing.");
    } catch (e) { setErr((e as Error).message); } finally { setFixing(""); }
  };
  useEffect(() => { go(); }, []);
  const off = r?.listings.filter((l) => l.writable === false) ?? [];
  const on = r?.listings.filter((l) => l.writable === true) ?? [];
  const unknown = r?.listings.filter((l) => l.writable === null) ?? [];
  return (
    <section className="panel" id="airbnb-control">
      <h3>Airbnb calendar control</h3>
      <p className="muted small">Airbnb decides, listing by listing, whether connected software may open and close dates. If it&apos;s off, Airbnb ignores what TrustiHost sends.</p>
      {err && <p className="callout">{err}</p>}
      {!r && !err && <p className="muted small">Checking with Airbnb…</p>}
      {r && <>
        {off.length > 0 && <div className="callout bad"><b>{off.length} listing{off.length === 1 ? "" : "s"} with sync switched off</b>
          <div className="ac-off">{off.map((l, i) => <div key={i} className="ac-row"><span>{l.name}</span>
            {l.rid && <button className="btn small primary" disabled={busy || !!fixing} onClick={() => fix(l.rid!)}>{fixing === l.rid ? "Connecting…" : "Connect to sync"}</button>}</div>)}</div></div>}
        {fixMsg && <p className="callout ok small">{fixMsg}</p>}
        {off.length === 0 && on.length > 0 && <p className="callout ok">✓ All {on.length} Airbnb listings let TrustiHost change their calendar.</p>}
        {off.length === 0 && on.length === 0 && <p className="muted small">{r.raw ?? "Airbnb didn't report the setting for your listings."}</p>}
        {unknown.length > 0 && <p className="muted small">{unknown.length} listing{unknown.length === 1 ? "" : "s"} haven&apos;t reported the setting yet.</p>}
        {off.length > 0 && <div className="small"><b>If Connect to sync doesn&apos;t work, on Airbnb:</b>
          <ol style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            <li>On airbnb.co.uk on a computer (not the app), open <b>Listings</b>.</li>
            <li>Tick the listings above, then tap <b>Edit selected</b>.</li>
            <li>Choose <b>Sync settings</b>, pick <b>Only pricing and availability</b> (or <b>Everything</b>) and <b>Save</b>.</li>
            <li>If Airbnb doesn&apos;t show Sync settings, use the sync link in the email Airbnb sent when the listing was connected.</li>
            <li>Come back here and press <b>Check again</b>. Then unblock the dates again.</li>
          </ol></div>}
      </>}
      <button className="btn small" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={go}>{busy ? "Checking…" : "Check again"}</button>
    </section>
  );
}

type Compare = { windowFrom?: string | null; syncCategory?: string | null; writable?: boolean | null; airbnbStatus?: string | null; airbnbTitle?: string | null; airbnbListing?: string | null; openResult?: { opened: number; airbnb: string; airbnbError: string | null; stillClosed: string[] | null }; held?: string[]; opened?: string[]; pulled?: number; name: string; repullId: string; airbnbId: string | null; repErr: string | null; airErr: string | null; airRaw: string | null; repullDays: number; airbnbDays: number;
  days: { date: string; repull: boolean | null; airbnb: boolean | null; trustihost: string | null }[] };
const shortDay = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
/** Turns a list of nights into "16 Dec – 18 Dec, 24 Dec". */
/** Repull's "Listing 50019 is inactive…" in plain English: the listing is switched off in Repull, so nothing can be changed on Airbnb. */
function siteError(msg: string | null | undefined) {
  if (msg && /listing \S+ is inactive/i.test(msg))
    return "this listing is switched off in Repull (one of the listings over your Repull plan), so TrustiHost can't change its calendar on Airbnb. Switch it on in Integrations → Booking sites → Live listings (swap it with one you don't use), then try again.";
  return msg ?? "";
}

function nightRanges(ds: string[]) {
  const out: string[] = [];
  let a = "", b = "";
  for (const d of ds) {
    if (b && addDays(b, 1) === d) { b = d; continue; }
    if (a) out.push(a === b ? shortDay(a) : `${shortDay(a)} – ${shortDay(b)}`);
    a = b = d;
  }
  if (a) out.push(a === b ? shortDay(a) : `${shortDay(a)} – ${shortDay(b)}`);
  return out.join(", ");
}
/** Re-sends "open" to Airbnb for nights TrustiHost has free, even when Airbnb's data says they're already open
 *  (an old block from previous software can still show in the Airbnb app). Nights with a booking or block in TrustiHost are skipped. */
function ForceOpen({ days, busy, onOpen }: { days: { date: string; trustihost: string | null }[]; busy: boolean; onOpen: (n: string[]) => void }) {
  const [from, setFrom] = useState(days[0]?.date ?? "");
  const [to, setTo] = useState(days[0]?.date ?? "");
  // Nights only blocked because they were copied from Airbnb ("site") can be opened too.
  const free = days.filter((d) => d.date >= from && d.date <= to && (!d.trustihost || d.trustihost === "site")).map((d) => d.date);
  return (
    <details className="mc-force"><summary>Airbnb app still shows dates closed?</summary>
      <p className="small">Pick the nights (check-in to last night). TrustiHost sends them to Airbnb as open again, even if Airbnb says they already are. Nights booked, or blocked by you, in TrustiHost are left alone. Blocks copied from Airbnb are opened too.</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <label className="small">From <input type="date" value={from} min={days[0]?.date} max={days[days.length - 1]?.date} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="small">To <input type="date" value={to} min={from} max={days[days.length - 1]?.date} onChange={(e) => setTo(e.target.value)} /></label>
        <button className="btn small primary" disabled={busy || !free.length} onClick={() => onOpen(free)}>{busy ? "Opening…" : free.length ? `Open ${free.length} night${free.length === 1 ? "" : "s"} on Airbnb` : "No free nights picked"}</button>
      </div>
    </details>
  );
}

function CompareAirbnb({ id }: { id: string }) {
  const [r, setR] = useState<Compare | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function go() {
    setBusy(true); setErr("");
    try { setR(await api<Compare>(`/api/channels/compare?property=${encodeURIComponent(id)}`)); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function openNights(nights: string[]) {
    setBusy(true); setErr("");
    try { setR(await api<Compare>(`/api/channels/compare?property=${encodeURIComponent(id)}`, { method: "POST", body: { action: "open", nights } })); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function pull() {
    setBusy(true); setErr("");
    try { setR(await api<Compare>(`/api/channels/compare?property=${encodeURIComponent(id)}`, { method: "POST", body: {} })); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  // Nights past the booking window are closed by Airbnb itself, not blocks: left out of what can be opened.
  const inWin = (d: string) => !r?.windowFrom || d < r.windowFrom;
  const air = r ? r.days.filter((d) => d.airbnb === true && !d.trustihost && inWin(d.date)).map((d) => d.date) : [];
  const rep = r ? r.days.filter((d) => d.repull === true && !d.trustihost && inWin(d.date)).map((d) => d.date) : [];
  const lag = r ? r.days.filter((d) => d.airbnb === true && d.repull === false).map((d) => d.date) : [];
  const shutAir = r ? r.days.filter((d) => d.airbnb === true).length : 0;
  return (
    <div className="mc-cmp">
      <button className="btn small" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={go}>{busy ? "Comparing…" : r ? "Compare again" : "Compare with Airbnb"}</button>
      {err && <p className="callout small">{err}</p>}
      {r && <div className="mc-cmp-out small">
        <p><b>Next 12 months.</b> Repull sent {r.repullDays} days{r.repErr ? <> (error: {r.repErr})</> : null}. Airbnb&apos;s calendar: {r.airbnbDays ? <>{r.airbnbDays} days, {shutAir} closed</> : <>couldn&apos;t be read{r.airErr ? `: ${r.airErr}` : ""}</>}.</p>
        {r.windowFrom && <p className="small">Airbnb takes no bookings from <b>{nightRanges([r.windowFrom])}</b> on, because of this listing&apos;s booking window (how far ahead guests can book, set in the Airbnb app under Availability). Those nights aren&apos;t blocks and can&apos;t be opened from here: lengthen the booking window on Airbnb to open them.</p>}
        {!air.length && !rep.length && r.airbnbDays > 0 && <p className="ok">✓ Every night closed on Airbnb and in Repull shows as booked or blocked in TrustiHost.</p>}
        {air.length > 0 && <p className="bad">Closed on Airbnb but open in TrustiHost: <b>{nightRanges(air)}</b>.</p>}
        {rep.length > 0 && <p className="bad">Closed in Repull but open in TrustiHost: <b>{nightRanges(rep)}</b>.</p>}
        {(air.length > 0 || rep.length > 0) && <>
          {(() => { const miss = [...new Set([...air, ...rep])].sort(); const h = miss.filter((d) => r.held?.includes(d)), o = miss.filter((d) => r.opened?.includes(d));
            return <>{h.length > 0 && <p className="small">TrustiHost closed {nightRanges(h)} itself (for a linked listing&apos;s booking), which is why they weren&apos;t showing.</p>}
              {o.length > 0 && <p className="small">{nightRanges(o)} were reopened in TrustiHost in the last 20 minutes; Airbnb may still be catching up.</p>}</>; })()}
          {(() => { const miss = [...new Set([...air, ...rep])]; const own = miss.filter((d) => !r.held?.includes(d));
            return <>{own.length > 0 && <p className="small">TrustiHost copies nights closed on Airbnb onto the Calendar at each sync (every few minutes). To show {nightRanges(own)} as blocked now, press <b>Copy to Calendar now</b>. To open {own.length === 1 ? "it" : "them"} on Airbnb instead, press the other button.</p>}
              <button className="btn small" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={pull}>{busy ? "Copying…" : "Copy to Calendar now"}</button>
              <button className="btn small primary" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => openNights(miss)}>{busy ? "Opening…" : `Open ${nightRanges(miss)} on Airbnb`}</button></>; })()}
        </>}
        {typeof r.pulled === "number" && !air.length && !rep.length && <p className="ok">✓ Brought in. These nights now show on the Calendar.</p>}
        {r.openResult && (r.openResult.airbnb === "failed"
          ? <p className="bad">Repull opened them, but Airbnb refused: {siteError(r.openResult.airbnbError)}</p>
          : r.openResult.stillClosed?.length ? <p className="bad">Sent, but Airbnb still shows {nightRanges(r.openResult.stillClosed)} closed. That usually means Airbnb won&apos;t let software change this listing&apos;s calendar (see Airbnb calendar control below), or a minimum-stay or advance-notice setting on Airbnb is hiding them.</p>
          : <p className="ok">✓ Opened on Airbnb and Repull.</p>)}
        {lag.length > 0 && <p className="warn">Closed on Airbnb but still open in Repull&apos;s own calendar: <b>{nightRanges(lag)}</b>. Repull hasn&apos;t caught up with Airbnb for these nights.</p>}
        {r.airbnbDays === 0 && <p className="warn">TrustiHost couldn&apos;t read this listing&apos;s Airbnb calendar through Repull, so nights closed straight on Airbnb can&apos;t come through. Send this to Repull support with the technical details below.</p>}
        <ForceOpen days={r.days.filter((d) => inWin(d.date))} busy={busy} onOpen={openNights} />
        <p className="small"><b>Linked Airbnb listing:</b> {r.airbnbTitle ?? "name not available"}{r.airbnbListing ? ` (Airbnb id ${r.airbnbListing})` : ""}. Check this is the listing you&apos;re looking at in the Airbnb app.</p>
        {(r.writable === false || (r.syncCategory && !/all|rates|availability/i.test(r.syncCategory))) && <p className="bad">Airbnb won&apos;t let software change this listing&apos;s calendar (sync setting: {r.syncCategory ?? "unknown"}{r.writable === false ? ", not writable" : ""}). On the Airbnb website, open this listing&apos;s connected software settings and set it to sync everything (pricing and availability), then try again.</p>}
        {(r.syncCategory || r.writable !== null && r.writable !== undefined) && r.writable !== false && <p className="small muted">Airbnb sync setting: {r.syncCategory ?? "not given"}{r.writable === true ? " · writable" : ""}{r.airbnbStatus ? ` · ${r.airbnbStatus}` : ""}</p>}
        <details><summary>Technical details</summary><p className="muted">Repull listing {r.repullId}{r.airbnbId ? ` · Airbnb calendar id ${r.airbnbId}` : ""}</p>{r.airRaw && <pre className="mc-cmp-raw">{r.airRaw}</pre>}</details>
      </div>}
    </div>
  );
}

function PropertyConnections({ p, me, reload }: { p: Prop; me: Me; reload: () => void }) {
  const [adding, setAdding] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const act = async (id: string, fn: () => Promise<unknown>) => { setBusy(id); setErr(""); try { await fn(); reload(); } catch (e) { setErr((e as Error).message); } finally { setBusy(""); } };
  return (
    <section className="panel" id={`p-${p.id}`}>
      <div className="row"><div className="grow"><h3>{p.name}</h3><p className="muted small">{p.city}{p.fromRepull ? " · booking site connected" : ""}{p.active ? "" : " · hidden from guests"}</p></div>
        {me.is_admin && <button className="btn small primary" onClick={() => setAdding(!adding)}>{adding ? "Close" : "+ Connect a platform"}</button>}</div>
      {p.feeds.length === 0 && !adding && <p className="muted small">No platforms connected yet.</p>}
      {p.feeds.map((f) => (
        <div key={f.id} className="conn">
          <span className="legend-dot" style={{ background: PLATFORMS.find((x) => x.key === f.channel)?.color }} />
          <div className="grow" style={{ minWidth: 0 }}>
            <b>{channelName(f.channel)}</b>{" "}
            {f.last_status === "error" ? <span className="pill s-escalated">Not syncing</span> : f.last_status === "ok" ? <span className="pill s-fixed">Connected</span> : <span className="pill sev-routine">Waiting</span>}
            <div className="muted small">{f.last_status === "error" ? f.last_error : `${f.event_count} booking${f.event_count === 1 ? "" : "s"} and blocks found`}{f.last_synced_at ? ` · checked ${ago(f.last_synced_at)}` : ""}</div>
          </div>
          <button className="btn small" disabled={!!busy} onClick={() => act(f.id, () => api("/api/channels/sync", { body: { feedId: f.id } }))}>{busy === f.id ? "Syncing…" : "Sync"}</button>
          {me.is_admin && <button className="btn small" disabled={!!busy} onClick={() => act(f.id + "x", () => api(`/api/channels/feeds/${f.id}`, { method: "DELETE" }))}>Disconnect</button>}
        </div>
      ))}
      {err && <p className="callout">{err}</p>}
      {p.fromRepull && <CompareAirbnb id={p.id} />}
      {adding && <ConnectForm propertyId={p.id} onDone={() => { setAdding(false); reload(); }} />}
      <button className="btn small" style={{ alignSelf: "flex-start" }} onClick={() => setShowExport(!showExport)}>{showExport ? "Hide" : "Show"} TrustiHost calendar links for this listing</button>
      {showExport && (
        <div className="field" style={{ gap: 8 }}>
          <p className="muted small">Paste the matching link into each platform&apos;s &quot;import calendar&quot; setting. Each link leaves out that platform&apos;s own bookings. Keep these links private.</p>
          {p.exportLinks.filter((l) => l.channel !== "other" && l.channel !== "google").map((l) => (
            <div key={l.channel} className="field" style={{ gap: 4 }}>
              <span className="small"><b>For {channelName(l.channel)}:</b> <span className="muted">{PLATFORMS.find((x) => x.key === l.channel)?.importHelp}</span></span>
              <CopyField value={l.url} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function ConnectForm({ propertyId, onDone }: { propertyId: string; onDone: () => void }) {
  const [channel, setChannel] = useState<string>("airbnb");
  const [url, setUrl] = useState("");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const pl = PLATFORMS.find((x) => x.key === channel)!;
  return (
    <form className="panel" style={{ background: "var(--bg)" }} onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try {
        const r = await api<{ last_status: string; last_error: string | null }>("/api/channels/feeds", { body: { propertyId, channel, url } });
        if (r.last_status === "error") setErr(`Connected, but the first sync failed: ${r.last_error}`); else onDone();
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <div className="chips">{PLATFORMS.map((x) => <button key={x.key} type="button" className="chip" aria-pressed={channel === x.key} onClick={() => setChannel(x.key)}>{x.name}</button>)}</div>
      <p className="small"><b>Where to find it:</b> {pl.exportHelp}</p>
      <div className="field"><label htmlFor={`cu-${propertyId}`}>{pl.name} calendar link</label>
        <input id={`cu-${propertyId}`} type="text" inputMode="url" autoComplete="off" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… .ics" /></div>
      {err && <p className="callout">{err}</p>}
      <button className="btn primary" style={{ alignSelf: "flex-start" }} disabled={busy || !url.trim()}>{busy ? "Connecting…" : `Connect ${pl.name}`}</button>
    </form>
  );
}

function CopyField({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="row" style={{ flexWrap: "nowrap" }}>
      <input type="text" readOnly value={value} onFocus={(e) => e.target.select()} className="mono" style={{ fontSize: ".78rem" }} aria-label="Calendar link" />
      <button className="btn small" type="button" onClick={async () => { try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* select-and-copy still works */ } }}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}

/** Pick which listings share a tag (a street, building or area), so the Calendar can show just those. */
function TagEditor({ tag, props, onDone }: { tag: string; props: Prop[]; onDone: (show?: string) => void }) {
  const [name, setName] = useState(tag);
  const [on, setOn] = useState<Set<string>>(() => new Set(props.filter((p) => tag && (p.tags ?? []).includes(tag)).map((p) => p.id)));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  // Suggest listings whose name contains the tag, for a new tag.
  const suggest = () => { const w = name.trim().toLowerCase(); if (w) setOn(new Set(props.filter((p) => p.name.toLowerCase().includes(w)).map((p) => p.id))); };
  const save = async () => {
    const n = name.trim(); if (!n) { setErr("Give the tag a name."); return; }
    setBusy(true); setErr("");
    try {
      if (tag && n !== tag) await api("/api/channels/tags", { body: { tag, rename: n } });
      await api("/api/channels/tags", { body: { tag: n, propertyIds: [...on] } });
      onDone(n);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    try { await api("/api/channels/tags", { body: { tag, remove: true } }); onDone(""); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const list = props.filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()));
  return <div className="mc-tagform">
    <label className="field"><span>Tag name</span><input type="text" value={name} maxLength={40} placeholder="e.g. Great Noli, Kensington Road" onChange={(e) => setName(e.target.value)} /></label>
    <div className="row"><b className="grow">{on.size} listing{on.size === 1 ? "" : "s"} tagged</b>{!tag && name.trim() && <button type="button" className="btn small" onClick={suggest}>Tick listings with &ldquo;{name.trim()}&rdquo; in the name</button>}</div>
    <input type="search" placeholder="Search listings" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search listings" />
    <div className="mc-taglist">{list.map((p) => <label key={p.id}><input type="checkbox" checked={on.has(p.id)} onChange={(e) => { const n = new Set(on); if (e.target.checked) n.add(p.id); else n.delete(p.id); setOn(n); }} /><span>{p.name}</span></label>)}</div>
    {err && <p className="callout">{err}</p>}
    <div className="row">{tag && <button type="button" className="btn small" disabled={busy} onClick={remove}>Delete tag</button>}<span className="grow" /><button type="button" className="btn" disabled={busy} onClick={() => onDone()}>Cancel</button><button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button></div>
  </div>;
}
