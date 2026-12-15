"use client";
import SafeImg from "@/components/SafeImg";
import BookingEdit, { money } from "@/components/BookingEdit";
import Link from "next/link";
import { Suspense, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import StaffGate, { type Me } from "@/components/StaffGate";
import { Ic } from "@/components/AppShell";
import { api, ago } from "@/components/client";
import { CopyLink, LinkBox, buildingLink, reportLink, useGuestOrigin } from "@/components/GuestLink";
import { PLATFORMS } from "@/lib/channels-client";
import { SECTIONS, type Knowledge, type ProfileData } from "@/lib/property-profile";
import { KnowledgeHub, Photos, TabForm, type Home, type Photo } from "./sections";

type Feed = { id: string; channel: string; last_synced_at: string | null; last_status: string | null; last_error: string | null; event_count: number };
type OvProp = { id: string; feeds: Feed[]; exportLinks: { channel: string; url: string }[] };
type Booking = { id: string; property_id: string; channel: string; source: string; check_in: string; check_out: string; kind: string; guest_name: string | null; guests: number | null; total: string | null; currency: string | null; monthly?: string | null; note: string | null; conflict: boolean };
type Rates = { base: number | null; weekend: number | null; minStay: number | null; currency: string; days: Record<string, { price: number | null; min: number | null }> };
type Overview = { properties: OvProp[]; bookings: Booking[]; rates: Record<string, Rates> };
type ListItem = { id: string; name: string; city: string; cover: string | null };

const SYM: Record<string, string> = { GBP: "£", EUR: "€", USD: "$" };
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const diff = (a: string, b: string) => Math.round((new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / 86400000);
const nice = (s: string, o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) => new Date(s + "T00:00:00Z").toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
const siteKey = (k: string) => (/booking/i.test(k) ? "booking" : /vrbo|homeaway/i.test(k) ? "vrbo" : /plum/i.test(k) ? "plumguide" : k.toLowerCase());
const channelName = (k: string) => PLATFORMS.find((p) => p.key === k)?.name ?? ({ direct: "Direct", plumguide: "Plum Guide" } as Record<string, string>)[k] ?? k;
const colorOf = (k: string) => (k === "direct" ? "#483283" : PLATFORMS.find((p) => p.key === k)?.color ?? "#7a6a9b");
const TILE = ["#1a1430", "#362768", "#8a6d2b", "#362768", "#433a5e", "#7a3b2e", "#3d345a"];
const tileColor = (s: string) => TILE[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % TILE.length];
const initials = (s: string) => s.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "•";

export default function HomePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <StaffGate>{(me) => <main className="wrap"><div className="wide pd"><Suspense fallback={<p className="muted">Loading…</p>}><HomeSettings id={id} me={me} /></Suspense></div></main>}</StaffGate>;
}

function HomeSettings({ id, me }: { id: string; me: Me }) {
  const router = useRouter();
  const sp = useSearchParams();
  const section = SECTIONS.find((s) => s.key === sp.get("s")) ?? SECTIONS[0];
  const tab = section.tabs?.find((t) => t.key === sp.get("t")) ?? section.tabs?.[0];
  const [home, setHome] = useState<Home | null>(null);
  const [data, setData] = useState<ProfileData>({});
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [err, setErr] = useState("");
  const canEdit = me.is_admin;
  const go = useCallback((s: string, t?: string) => router.push(`/staff/properties/${id}?s=${s}${t ? `&t=${t}` : ""}`, { scroll: false }), [router, id]);

  const load = useCallback(() => api<{ property: Home; data: ProfileData; photos: Photo[] }>(`/api/staff/properties/${id}/profile`)
    .then((r) => { setHome(r.property); setData(r.data); setPhotos(r.photos); setErr(""); }).catch((e) => setErr((e as Error).message)), [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (home) document.title = `${home.name} · ${section.label}`; }, [home, section]);

  if (err && !home) return <><p className="callout">{err}</p><Link href="/staff/properties" className="pd-link">Back to your listings</Link></>;
  if (!home) return <p className="muted">Loading…</p>;

  return (<>
    <header className="pd-head">
      <div className="pd-crumb"><Link href={home.kind === "room" ? "/staff/properties?type=rooms" : "/staff/properties"} className="pd-link"><Ic n="back" s={16} />{home.kind === "room" ? "Rooms" : "Properties"}</Link></div>
      <h1>{section.label}</h1>
      <Switcher id={id} home={home} cover={photos[0]?.url ?? null} onPick={(x) => router.push(`/staff/properties/${x}?s=${section.key}${tab ? `&t=${tab.key}` : ""}`)} />
    </header>
    <nav className="pd-secnav" aria-label="Sections">
      {SECTIONS.map((s) => <button key={s.key} className={s.key === section.key ? "on" : ""} onClick={() => go(s.key)}>{s.label}</button>)}
    </nav>
    {section.tabs && section.tabs.length > 1 && (
      <nav className="pd-tabs" role="tablist" aria-label={section.label}>
        {section.tabs.map((t) => <button key={t.key} role="tab" aria-selected={t.key === tab?.key} onClick={() => go(section.key, t.key)}>{t.title}</button>)}
      </nav>
    )}
    {!canEdit && <p className="pd-note"><Ic n="shield" s={18} />Only admins can change these settings.</p>}

    {section.key === "overview" ? <OverviewSection home={home} data={data} photos={photos} canEdit={canEdit} setHome={setHome} go={go} />
      : section.key === "calendar" ? <HomeCalendar home={home} canEdit={canEdit} />
      : section.key === "knowledge" ? <KnowledgeHub home={home} data={data} canEdit={canEdit} go={go} onSaved={(k: Knowledge[]) => setData({ ...data, knowledge: k })} onNotes={(n) => setHome({ ...home, notes: n })} />
      : tab ? <TabForm key={tab.key} tab={tab} home={home} data={data} canEdit={canEdit} onSaved={(d) => { setData(d); load(); }}
          top={tab.key === "essentials" ? <Photos home={home} photos={photos} setPhotos={setPhotos} canEdit={canEdit} /> : undefined} />
      : null}
  </>);
}

/* ---------------- choose another home ---------------- */

function Switcher({ id, home, cover, onPick }: { id: string; home: Home; cover: string | null; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<ListItem[] | null>(null);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open && !list) api<{ properties: ListItem[] }>("/api/staff/properties").then((r) => setList(r.properties)).catch(() => setList([])); }, [open, list]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away); return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const shown = (list ?? []).filter((p) => !q.trim() || `${p.name} ${p.city}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="pd-switch-wrap" ref={ref}>
      <button className="pd-switcher" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Showing ${home.name}. Choose another home`}>
        <Thumb name={home.name} cover={cover} /><span>{home.name}</span><Ic n="chev" s={18} />
      </button>
      {open && <div className="pd-switch-menu" role="listbox">
        <label className="pd-search sm"><Ic n="search" s={16} /><input autoFocus type="search" placeholder="Find a listing" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        {list === null ? <p className="muted small" style={{ padding: 10 }}>Loading…</p> : shown.map((p) => (
          <button key={p.id} role="option" aria-selected={p.id === id} onClick={() => { setOpen(false); if (p.id !== id) onPick(p.id); }}>
            <Thumb name={p.name} cover={p.cover} /><span><b>{p.name}</b>{p.city && <small className="muted">{p.city}</small>}</span>
          </button>
        ))}
      </div>}
    </div>
  );
}

function Thumb({ name, cover }: { name: string; cover: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element
  return cover ? <SafeImg className="pd-thumb" src={cover} width={240} fallback={<span className="pd-thumb" style={{ background: tileColor(name) }} aria-hidden="true">{initials(name)}</span>} /> : <span className="pd-thumb" style={{ background: tileColor(name) }} aria-hidden="true">{initials(name)}</span>;
}

/* ---------------- overview ---------------- */

function OverviewSection({ home, data, photos, canEdit, setHome, go }: { home: Home; data: ProfileData; photos: Photo[]; canEdit: boolean; setHome: (h: Home) => void; go: (s: string, t?: string) => void }) {
  const router = useRouter();
  const [ov, setOv] = useState<OvProp | null>(null);
  const [name, setName] = useState(home.name);
  const [building, setBuilding] = useState(home.building);
  const [msg, setMsg] = useState(""), [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const origin = useGuestOrigin();
  const [del, setDel] = useState(false), [delBusy, setDelBusy] = useState(false);
  useEffect(() => { api<Overview>(`/api/channels/overview?days=7`).then((r) => setOv(r.properties.find((p) => p.id === home.id) ?? null)).catch(() => {}); }, [home.id]);
  const patch = async (body: Record<string, unknown>, ok: string) => {
    setErr(""); setMsg("");
    try { await api(`/api/staff/properties/${home.id}`, { method: "PATCH", body }); setHome({ ...home, ...body }); setMsg(ok); } catch (e) { setErr((e as Error).message); }
  };
  const linked = new Set(ov?.feeds.map((f) => f.channel) ?? []);
  const exportLink = ov?.exportLinks.find((l) => l.channel === "other")?.url ?? "";
  const steps: [boolean, string, string, string?][] = [
    [photos.length > 0, "Add photos", "details", "essentials"],
    [!!data.essentials?.listing_title && !!data.essentials?.summary, "Write a title and description", "details", "essentials"],
    [!!data.arrival?.checkin_from || !!data.arrival?.arrival_steps, "Add arrival details", "details", "arrival"],
    [Number(data.base?.nightly) > 0, "Set a nightly price", "pricing", "base"],
    [Number(data.general?.min_stay) > 0, "Set a minimum stay", "availability", "general"],
    [!!home.notes.trim() || (data.knowledge?.length ?? 0) > 0, "Teach the guest assistant", "knowledge"],
    [!!data.cancellation?.direct, "Choose a cancellation policy", "policies"],
    [linked.size > 0 || home.sites.length > 0, "Link a booking site", "channels"],
  ];
  const done = steps.filter((s) => s[0]).length;

  return (
    <div className="pd-ov">
      <section className="pd-card pd-progress">
        <div className="pd-card-head"><div><h2>Setup</h2><p className="muted">{done === steps.length ? "Everything's set up for this listing." : `${done} of ${steps.length} done. Finish these so guests and your team have what they need.`}</p></div><b className="pd-pct">{Math.round((done / steps.length) * 100)}%</b></div>
        <div className="pd-bar"><span style={{ width: `${(done / steps.length) * 100}%` }} /></div>
        <div className="pd-steps">{steps.map(([ok, label, s, t]) => (
          <button key={label} className={ok ? "ok" : ""} onClick={() => (s === "channels" ? router.push(`/channels?view=connections#p-${home.id}`) : go(s, t))}>
            <span className="pd-tick">{ok ? <Ic n="check" s={16} /> : null}</span>{label}<Ic n="chev" s={16} />
          </button>
        ))}</div>
      </section>

      <section className="pd-card">
        <div className="pd-card-head"><div><h2>Booking sites</h2><p className="muted">Sites linked to this listing. A booking on one blocks the dates on the others.</p></div>
          <Link className="pd-link" href={`/channels?view=connections#p-${home.id}`}>Manage links</Link></div>
        {home.sites.map((k) => <div key={k} className="pd-site"><i style={{ background: colorOf(siteKey(k)) }}>{channelName(siteKey(k))[0]}</i><div className="grow"><b>{channelName(siteKey(k))}</b><small className="muted">Connected. Bookings, guest messages and photos come in by themselves, and dates booked elsewhere are blocked here.</small></div><em className="pd-pill green">Connected</em></div>)}
        {ov === null ? <p className="muted small">Loading…</p> : ov.feeds.map((f) => (
          <div key={f.id} className="pd-site"><i style={{ background: colorOf(f.channel) }}>{channelName(f.channel)[0]}</i>
            <div className="grow"><b>{channelName(f.channel)}</b><small className="muted">{f.last_status === "error" ? f.last_error : `${f.event_count} booking${f.event_count === 1 ? "" : "s"} and blocks found`}{f.last_synced_at ? ` · checked ${ago(f.last_synced_at)}` : ""}</small></div>
            <em className={`pd-pill ${f.last_status === "error" ? "red" : f.last_status === "ok" ? "green" : "grey"}`}>{f.last_status === "error" ? "Not syncing" : f.last_status === "ok" ? "Connected" : "Waiting"}</em>
          </div>
        ))}
        {ov && ov.feeds.length === 0 && !home.sites.length && <p className="muted small">No booking sites linked yet.</p>}
        <div className="pd-reach">
          <span className="pd-reach-ic"><Ic n="grow" s={20} /></span>
          <div className="grow"><b>Reach more guests on other sites</b><p className="muted small">Link the sites this listing is listed on so their bookings show in your calendar and dates can't be booked twice.</p></div>
          <div className="pd-reach-btns">{PLATFORMS.filter((p) => ["airbnb", "booking", "vrbo"].includes(p.key) && !linked.has(p.key) && !home.sites.some((k) => siteKey(k) === p.key)).map((p) => (
            <Link key={p.key} href="/staff/integrations" className="pd-chipbtn">+ {p.name}</Link>
          ))}</div>
        </div>
      </section>

      <section className="pd-card">
        <div className="pd-row"><div className="pd-label"><b>Status</b><p className="muted small">Hidden listings can&apos;t be found by guests and aren&apos;t on your bill.</p></div>
          <div className="pd-control"><select value={home.active ? "shown" : "hidden"} disabled={!canEdit} onChange={(e) => patch({ active: e.target.value === "shown" }, e.target.value === "shown" ? "Guests can find this listing again." : "This listing is hidden from guests.")}>
            <option value="shown">Shown to guests</option><option value="hidden">Hidden from guests</option></select></div></div>
        <div className="pd-row"><div className="pd-label"><b>Type of listing</b><p className="muted small">A property is a whole apartment or house. A room is one room in a hotel, B&amp;B or shared house.</p></div>
          <div className="pd-control"><select value={home.kind} disabled={!canEdit} onChange={(e) => patch({ kind: e.target.value }, e.target.value === "room" ? "This listing is now a room." : "This listing is now a property.")}>
            <option value="property">Property (whole home)</option><option value="room">Room</option></select></div></div>
        {home.kind === "room" && <div className="pd-row"><div className="pd-label"><b>Building</b><p className="muted small">The hotel, B&amp;B or house this room is in. Rooms are grouped by building.</p></div>
          <div className="pd-control pd-inline"><input type="text" value={building} maxLength={120} disabled={!canEdit} placeholder="e.g. Harbour Hotel" onChange={(e) => setBuilding(e.target.value)} />
            {canEdit && <button className="pd-btn" disabled={building.trim() === home.building} onClick={() => patch({ building: building.trim() }, "Building saved.")}>Save</button>}</div></div>}
        <div className="pd-row"><div className="pd-label"><b>Listing name</b><p className="muted small">Shown to guests on their help page, and to your team.</p></div>
          <div className="pd-control pd-inline"><input type="text" value={name} maxLength={120} disabled={!canEdit} onChange={(e) => setName(e.target.value)} />
            {canEdit && <button className="pd-btn" disabled={!name.trim() || name === home.name} onClick={() => patch({ name: name.trim() }, "Name saved.")}>Save</button>}</div></div>
        <div className="pd-row"><div className="pd-label"><b>Export calendar</b><p className="muted small">Send this listing&apos;s bookings to another calendar or app. Keep the link private.</p></div>
          <div className="pd-control pd-inline"><input type="text" readOnly value={exportLink || "Loading…"} onFocus={(e) => e.target.select()} className="mono" aria-label="Calendar link" />
            <button className="pd-btn" disabled={!exportLink} onClick={async () => { try { await navigator.clipboard.writeText(exportLink); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* select and copy still works */ } }}>{copied ? "Copied" : "Copy link"}</button></div></div>
        {(msg || err) && <p className={`callout${msg ? " ok" : ""}`}>{err || msg}</p>}
      </section>

      <section className="pd-card pd-qr">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/qr/${home.slug}`} alt={`QR code for ${home.name}`} width={150} height={150} />
        <div className="grow">
          <h2>Guest help page</h2>
          <p className="muted">Guests scan this QR code{home.code ? <> or type stay code <b className="mono">{home.code}</b> at /report</> : null} to report a problem or ask the assistant for help. Or send them this link. It opens the same page:</p>
          <LinkBox url={origin ? reportLink(origin, home.slug) : ""} name={home.name} />
          <div className="pd-btns">
            <a className="pd-btn" href={`/api/qr/${home.slug}?download`}>Download QR code</a>
            <a className="pd-btn" href={`/sign/${home.slug}`} target="_blank" rel="noreferrer">Printable sign</a>
            <a className="pd-btn" href={`/p/${home.slug}`} target="_blank" rel="noreferrer">Open guest page</a>
          </div>
        </div>
      </section>

      {home.kind === "room" && home.building && <BuildingQr building={home.building} origin={origin} />}

      {canEdit && <section className="pd-card pd-danger">
        <div className="pd-card-head"><div><h2>Delete this listing</h2><p className="muted">Removes the listing with all its reports, chats, photos and settings. Its QR code stops working. This can&apos;t be undone.</p></div>
          {!del && <button className="pd-btn danger" onClick={() => setDel(true)}>Delete…</button>}</div>
        {del && <div className="pd-btns">
          {home.repull && <p className="small">It comes from your linked booking site, so it will come back the next time it syncs. To keep it away, hide it instead.</p>}
          <button className="pd-btn danger" disabled={delBusy} onClick={async () => {
            setDelBusy(true);
            try { await api(`/api/staff/properties/${home.id}`, { method: "DELETE" }); router.push("/staff/properties"); } catch (e) { setErr((e as Error).message); setDelBusy(false); }
          }}>{delBusy ? "Deleting…" : `Yes, delete ${home.name}`}</button>
          {home.active && <button className="pd-btn" onClick={() => { patch({ active: false }, "This listing is hidden from guests."); setDel(false); }}>Hide it instead</button>}
          <button className="pd-btn" onClick={() => setDel(false)}>Cancel</button>
        </div>}
      </section>}
    </div>
  );
}

/* ---------------- one home's calendar ---------------- */

function HomeCalendar({ home, canEdit }: { home: Home; canEdit: boolean }) {
  const today = iso(new Date());
  const [month, setMonth] = useState(today.slice(0, 8) + "01");
  const start = useMemo(() => { const wd = (new Date(month + "T00:00:00Z").getUTCDay() + 6) % 7; return addDays(month, -wd); }, [month]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [rates, setRates] = useState<Rates | null>(null);
  const [sel, setSel] = useState<{ a: string; b: string | null } | null>(null);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [editBooking, setEditBooking] = useState(false);
  const [f, setF] = useState({ price: "", min: "" });
  const [busy, setBusy] = useState(""), [msg, setMsg] = useState(""), [err, setErr] = useState("");

  const load = useCallback(() => api<Overview>(`/api/channels/overview?from=${start}&days=42`).then((r) => {
    setBookings(r.bookings.filter((b) => b.property_id === home.id)); setRates(r.rates?.[home.id] ?? null);
  }).catch((e) => setErr((e as Error).message)), [start, home.id]);
  useEffect(() => { load(); }, [load]);
  // Dynamic Pricing switched on (and sending to the booking sites) for this listing: prices aren't set by hand.
  const [dynamic, setDynamic] = useState(false);
  useEffect(() => { api<{ dynamic?: boolean }>(`/api/staff/properties/${home.id}/days?from=${start}&to=${start}`).then((r) => setDynamic(!!r.dynamic)).catch(() => {}); }, [home.id, start]);

  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const bookingOn = (d: string) => bookings.find((b) => b.check_in <= d && d < b.check_out);
  const range = sel ? (sel.b ? [sel.a < sel.b ? sel.a : sel.b, sel.a < sel.b ? sel.b : sel.a] : [sel.a, sel.a]) : null;
  const inRange = (d: string) => !!range && d >= range[0] && d <= range[1];
  const sym = SYM[rates?.currency ?? "GBP"] ?? "£";
  const priceOf = (d: string) => { const own = rates?.days[d]?.price; if (own !== undefined && own !== null) return own; const wd = new Date(d + "T00:00:00Z").getUTCDay(); return (wd === 5 || wd === 6) && rates?.weekend ? rates.weekend : rates?.base ?? null; };
  const minOf = (d: string) => rates?.days[d]?.min ?? rates?.minStay ?? null;

  function pick(d: string) {
    const b = bookingOn(d);
    if (b) { setBooking(b); setEditBooking(false); setSel(null); return; }
    setBooking(null); setMsg(""); setErr("");
    if (!sel || sel.b) { setSel({ a: d, b: null }); setF({ price: rates?.days[d]?.price?.toString() ?? "", min: rates?.days[d]?.min?.toString() ?? "" }); }
    else setSel({ ...sel, b: d });
  }
  async function run(label: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(label); setErr(""); setMsg("");
    try {
      const r = await fn() as { sent?: number; note?: string | null } | undefined;
      setMsg(r?.note ? r.note : r?.sent ? `${ok} Sent to your booking sites.` : ok); setSel(null); await load();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  const nights = range ? diff(range[0], range[1]) + 1 : 0;

  return (
    <div className="pd-cal-wrap">
      <section className="pd-card pd-cal">
        <div className="pd-cal-top">
          <button className="mc-ib" aria-label="Previous month" onClick={() => setMonth(addDays(month, -1).slice(0, 8) + "01")}><Ic n="back" s={18} /></button>
          <h2>{nice(month, { month: "long", year: "numeric" })}</h2>
          <button className="mc-ib" aria-label="Next month" onClick={() => setMonth(addDays(month, 32).slice(0, 8) + "01")}><Ic n="chev" s={18} /></button>
          <button className="pd-btn" onClick={() => setMonth(today.slice(0, 8) + "01")}>Today</button>
          <span className="grow" />
          <Link href="/channels" className="pd-link">All homes</Link>
        </div>
        <div className="pd-cal-grid">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <b key={d} className="pd-cal-dow">{d}</b>)}
          {days.map((d) => {
            const b = bookingOn(d);
            const p = priceOf(d), m = minOf(d);
            const startHere = b && (b.check_in === d || d === start);
            return (
              <button key={d} className={`pd-day${d.slice(0, 7) !== month.slice(0, 7) ? " out" : ""}${d === today ? " today" : ""}${d < today ? " past" : ""}${inRange(d) ? " sel" : ""}${b ? (b.kind === "blocked" ? " blocked" : " booked") : ""}${rates?.days[d] ? " own" : ""}`}
                style={b && b.kind !== "blocked" ? { ["--c" as string]: colorOf(b.channel) } : undefined} onClick={() => pick(d)} aria-label={`${nice(d, { weekday: "long", day: "numeric", month: "long" })}${b ? `, ${b.kind === "blocked" ? "blocked" : `booked by ${b.guest_name || channelName(b.channel)}`}` : ""}`}>
                <span className="pd-dn">{Number(d.slice(8))}</span>
                {b ? (startHere ? <span className="pd-bk">{b.kind === "blocked" ? "Blocked" : b.guest_name || channelName(b.channel)}{b.monthly ? <small className="pd-bk-mo"> · {money(b.monthly, b.currency).replace(/\.00$/, "")}/mo</small> : null}</span> : null)
                  : <span className="pd-pr">{p !== null && <b>{sym}{Math.round(p)}</b>}{m !== null && <small>☾ {m}</small>}</span>}
              </button>
            );
          })}
        </div>
        <p className="muted small">Click a night, then another, to choose dates. Prices in green are set for those nights only.</p>
      </section>

      <aside className="pd-card pd-cal-side">
        {booking && editBooking ? (<>
          <h3>{booking.guest_name || "Booking"}</h3>
          <BookingEdit key={booking.id} b={booking} defaultCurrency={rates?.currency} onCancel={() => setEditBooking(false)} onSaved={(v) => { const nb = { ...booking, ...v }; setBooking(nb); setBookings((all) => all.map((x) => (x.id === nb.id ? nb : x))); setEditBooking(false); }} />
        </>) : booking ? (<>
          <h3>{booking.kind === "blocked" ? "Blocked dates" : booking.guest_name || "Booking"}</h3>
          <p className="muted">{nice(booking.check_in, { weekday: "short", day: "numeric", month: "short" })} – {nice(booking.check_out, { weekday: "short", day: "numeric", month: "short" })} · {diff(booking.check_in, booking.check_out)} nights</p>
          <p className="small"><span className="legend-dot" style={{ background: colorOf(booking.channel), marginRight: 6 }} />{channelName(booking.channel)}{booking.guests ? ` · ${booking.guests} guests` : ""}</p>
          {booking.monthly ? <p className="small"><b>Rent: {money(booking.monthly, booking.currency)} a month</b><br /><span className="muted">{money(booking.total, booking.currency)} over the whole stay</span></p>
            : booking.total && <p className="small"><b>{booking.source === "manual" ? "Amount paid" : "Total"}: {money(booking.total, booking.currency)}</b></p>}
          {booking.note && <p className="small">{booking.note}</p>}
          {booking.conflict && <p className="callout bad small">This overlaps another booking.</p>}
          {canEdit && booking.source === "manual" && booking.kind === "booking" && <button className="pd-btn primary" onClick={() => setEditBooking(true)}>{booking.total || booking.monthly ? "Edit booking" : "Add amount paid"}</button>}
          {canEdit && booking.source === "manual" && <button className="pd-btn danger" disabled={!!busy} onClick={() => run("rm", () => api(`/api/channels/bookings/${booking.id}`, { method: "DELETE" }), booking.kind === "blocked" ? "Dates unblocked." : "Booking removed.").then(() => setBooking(null))}>{booking.kind === "blocked" ? "Unblock these dates" : "Remove this booking"}</button>}
          <button className="pd-btn" onClick={() => setBooking(null)}>Close</button>
        </>) : range ? (<>
          <h3>{nice(range[0], { weekday: "short", day: "numeric", month: "short" })}{nights > 1 ? ` – ${nice(range[1], { weekday: "short", day: "numeric", month: "short" })}` : ""}</h3>
          <p className="muted small">{nights} night{nights === 1 ? "" : "s"}{!sel?.b ? ". Click another night to choose more." : ""}</p>
          <label className="pd-fl"><span>Nightly price</span><div className="pd-num"><input type="number" min={0} inputMode="decimal" value={dynamic ? "" : f.price} disabled={!canEdit || dynamic} onChange={(e) => setF({ ...f, price: e.target.value })} placeholder={dynamic ? "Set by Dynamic Pricing" : rates?.base ? String(rates.base) : "Standard price"} /><span>{sym}</span></div></label>
          {dynamic && <p className="muted small">Dynamic Pricing is on for this listing, so it sets the prices on your booking sites. <Link href="/dynamic-pricing">Turn it off</Link> to set prices by hand.</p>}
          <label className="pd-fl"><span>Minimum stay</span><div className="pd-num"><input type="number" min={1} value={f.min} disabled={!canEdit} onChange={(e) => setF({ ...f, min: e.target.value })} placeholder={rates?.minStay ? String(rates.minStay) : "Standard"} /><span>nights</span></div></label>
          {canEdit && <>
            <button className="pd-btn primary" disabled={!!busy || ((dynamic || !f.price) && !f.min)} onClick={() => run("save", () => api(`/api/staff/properties/${home.id}/days`, { method: "PUT", body: { from: range[0], to: range[1], ...(f.price && !dynamic ? { price: Number(f.price) } : {}), ...(f.min ? { minStay: Number(f.min) } : {}) } }), "Saved for those nights.")}>{busy === "save" ? "Saving…" : "Save for these nights"}</button>
            <button className="pd-btn" disabled={!!busy} onClick={() => run("reset", () => api(`/api/staff/properties/${home.id}/days`, { method: "PUT", body: { from: range[0], to: range[1], ...(dynamic ? {} : { price: null }), minStay: null } }), dynamic ? "Back to your standard minimum stay." : "Back to your standard price and minimum stay.")}>Use standard price</button>
            <button className="pd-btn dark" disabled={!!busy} onClick={() => run("block", () => api("/api/channels/bookings", { body: { propertyId: home.id, kind: "blocked", checkIn: range[0], checkOut: addDays(range[1], 1), note: "" } }), "Dates blocked on every linked booking site.")}>Block these dates</button>
          </>}
          <button className="pd-link" onClick={() => setSel(null)}>Clear selection</button>
        </>) : (<>
          <h3>Prices and availability</h3>
          <p className="muted small">Standard price: <b>{rates?.base ? `${sym}${rates.base}` : "not set"}</b>{rates?.weekend ? <> · weekends <b>{sym}{rates.weekend}</b></> : null}<br />Minimum stay: <b>{rates?.minStay ? `${rates.minStay} nights` : "not set"}</b></p>
          <p className="muted small">Choose dates on the calendar to change their price, minimum stay or block them. Click a booking to see it.</p>
          <Link href={`/staff/properties/${home.id}?s=pricing`} className="pd-link">Change standard price</Link>
          <Link href={`/staff/properties/${home.id}?s=availability`} className="pd-link">Change standard minimum stay</Link>
        </>)}
        {(msg || err) && <p className={`callout small${msg ? " ok" : ""}`}>{err || msg}</p>}
      </aside>
    </div>
  );
}

/** The one QR code for the whole building this room is in, shown on each of its rooms (not on the listings page). */
function BuildingQr({ building, origin }: { building: string; origin: string }) {
  const [b, setB] = useState<{ name: string; slug: string; code: string; rooms: number } | null>(null);
  useEffect(() => {
    api<{ buildings: { name: string; slug: string; code: string; rooms: number }[] }>("/api/staff/buildings")
      .then((d) => setB(d.buildings.find((x) => x.name.toLowerCase() === building.toLowerCase()) ?? null)).catch(() => {});
  }, [building]);
  if (!b) return null;
  return <section className="pd-card pd-qr">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={`/api/qr/building/${b.slug}`} alt={`QR code for ${b.name}`} width={150} height={150} loading="lazy" />
    <div className="grow">
      <h2>QR code for all of {b.name}</h2>
      <p className="muted">One sign for the whole building ({b.rooms} room{b.rooms === 1 ? "" : "s"}). Guests scan it, tap their room, and report the problem for that room. Stay code <b className="mono">{b.code}</b>.</p>
      <div className="pd-btns">
        <a className="pd-btn" href={`/api/qr/building/${b.slug}?download`}>Download QR code</a>
        <a className="pd-btn" href={`/sign/building/${b.slug}`} target="_blank" rel="noopener">Printable sign</a>
        <CopyLink url={origin ? buildingLink(origin, b.slug) : ""} />
      </div>
    </div>
  </section>;
}
