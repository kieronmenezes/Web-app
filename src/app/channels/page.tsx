"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import StaffGate, { type Me } from "@/components/StaffGate";
import { api, ago } from "@/components/client";
import { PLATFORMS, SOURCE_COLORS } from "@/lib/channels-client";

type Feed = { id: string; property_id: string; channel: string; url: string; last_synced_at: string | null; last_status: string | null; last_error: string | null; event_count: number };
type Prop = { id: string; name: string; city: string; active: boolean; fromHostaway: boolean; exportLinks: { channel: string; url: string }[]; feeds: Feed[] };
type Booking = { id: string; property_id: string; channel: string; source: string; check_in: string; check_out: string; kind: string; guest_name: string | null; guests: number | null; total: string | null; currency: string | null; note: string | null; conflict: boolean };
type Overview = { from: string; days: number; properties: Prop[]; bookings: Booking[]; stats: { listings: number; connections: number; upcoming: number; conflicts: number; failing: number }; hostaway: boolean };

const CELL = 40;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const diff = (a: string, b: string) => Math.round((new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / 86400000);
const nice = (s: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) => new Date(s + "T00:00:00Z").toLocaleDateString("en-GB", { ...opts, timeZone: "UTC" });
const startOfMonth = (s: string) => s.slice(0, 8) + "01";
const colorOf = (b: { channel: string }) => PLATFORMS.find((p) => p.key === b.channel)?.color ?? SOURCE_COLORS[b.channel] ?? "#7a6a9b";
const channelName = (k: string) => PLATFORMS.find((p) => p.key === k)?.name ?? (k === "direct" ? "Direct" : k);

export default function ChannelsPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide"><ChannelManager me={me} /></div></main>}</StaffGate>;
}

function ChannelManager({ me }: { me: Me }) {
  const [from, setFrom] = useState(() => startOfMonth(iso(new Date())));
  const [data, setData] = useState<Overview | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"calendar" | "connections">("calendar");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const days = useMemo(() => diff(from, addDays(startOfMonth(addDays(from, 32)), 0)), [from]); // whole month

  const load = useCallback(async () => {
    try { setData(await api<Overview>(`/api/channels/overview?from=${from}&days=${days}`)); setErr(""); }
    catch (e) { setErr((e as Error).message); }
  }, [from, days]);
  useEffect(() => { load(); }, [load]);

  async function run(label: string, fn: () => Promise<unknown>, done?: (r: unknown) => string) {
    setBusy(label); setMsg(""); setErr("");
    try { const r = await fn(); if (done) setMsg(done(r)); await load(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }

  if (!data && !err) return <p className="muted">Loading your calendars…</p>;
  if (!data) return <p className="callout">{err}</p>;
  const s = data.stats;

  return (<>
    <div className="row">
      <div className="field grow" style={{ gap: 4 }}><span className="label">Channel Manager</span><h1>Bookings across every platform</h1></div>
      <button className="btn" disabled={!!busy || !s.connections} onClick={() => run("sync", () => api<{ synced: number }>("/api/channels/sync", { body: {} }), (r) => `Synced ${(r as { synced: number }).synced} calendar connection(s).`)}>{busy === "sync" ? "Syncing…" : "Sync now"}</button>
      {data.hostaway && me.is_admin && <button className="btn" disabled={!!busy} onClick={() => run("hostaway", () => api<{ imported: number }>("/api/channels/hostaway", { body: {} }), (r) => `Imported ${(r as { imported: number }).imported} reservations from Hostaway.`)}>{busy === "hostaway" ? "Importing…" : "Import from Hostaway"}</button>}
    </div>
    <div className="kpis">
      <div className="kpi"><b>{s.listings}</b><span>Listings</span></div>
      <div className="kpi"><b>{s.connections}</b><span>Platform connections</span></div>
      <div className="kpi"><b>{s.upcoming}</b><span>Upcoming bookings</span></div>
      <div className="kpi" style={s.conflicts ? { borderColor: "var(--red)", background: "var(--red-soft)" } : undefined}><b>{s.conflicts}</b><span>Double-booked stays</span></div>
    </div>
    {s.conflicts > 0 && <p className="callout bad"><b>Double booking:</b> {s.conflicts} stays overlap on the same listing. They&apos;re outlined in red on the calendar. Cancel or move one on its platform.</p>}
    {s.failing > 0 && <p className="callout">{s.failing} calendar connection{s.failing > 1 ? "s aren't" : " isn't"} syncing. See Connections for what went wrong.</p>}
    {msg && <p className="callout ok">{msg}</p>}
    {err && <p className="callout">{err}</p>}

    <div className="seg" role="tablist" aria-label="View" style={{ alignSelf: "flex-start" }}>
      <button role="tab" aria-pressed={tab === "calendar"} aria-selected={tab === "calendar"} onClick={() => setTab("calendar")}>Calendar</button>
      <button role="tab" aria-pressed={tab === "connections"} aria-selected={tab === "connections"} onClick={() => setTab("connections")}>Connections</button>
    </div>

    {data.properties.length === 0 ? (
      <div className="empty">No listings yet. Add them, or sync them from Hostaway, on the <a href="/staff/properties">Properties page</a>, then connect each one to its booking platforms here.</div>
    ) : tab === "calendar" ? (
      <Calendar data={data} from={from} days={days} setFrom={setFrom} reload={load} />
    ) : (
      <Connections data={data} me={me} reload={load} />
    )}
  </>);
}

/* ---------------- calendar ---------------- */

function Calendar({ data, from, days, setFrom, reload }: { data: Overview; from: string; days: number; setFrom: (s: string) => void; reload: () => void }) {
  const [sel, setSel] = useState<Booking | null>(null);
  const [adding, setAdding] = useState(false);
  const today = iso(new Date());
  const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
  const used = new Set(data.bookings.map((b) => b.channel));
  const props = data.properties;

  return (
    <section className="panel" style={{ gap: 12 }}>
      <div className="row">
        <button className="btn small" aria-label="Previous month" onClick={() => setFrom(startOfMonth(addDays(from, -1)))}>←</button>
        <b style={{ minWidth: 140, textAlign: "center" }}>{nice(from, { month: "long", year: "numeric" })}</b>
        <button className="btn small" aria-label="Next month" onClick={() => setFrom(startOfMonth(addDays(from, 32)))}>→</button>
        <button className="btn small" onClick={() => setFrom(startOfMonth(today))}>Today</button>
        <span className="grow" />
        <button className="btn small primary" onClick={() => setAdding(!adding)}>{adding ? "Close" : "+ Direct booking or block"}</button>
      </div>
      {adding && <AddBooking props={props} onDone={() => { setAdding(false); reload(); }} />}
      <div className="tl-scroll">
        <div className="tl" style={{ gridTemplateColumns: `minmax(150px, 200px) repeat(${days}, ${CELL}px)` }}>
          <div className="tl-corner">Listing</div>
          {dates.map((d) => {
            const wd = new Date(d + "T00:00:00Z").getUTCDay();
            return <div key={d} className={`tl-day${wd === 0 || wd === 6 ? " we" : ""}${d === today ? " today" : ""}`}><span>{nice(d, { weekday: "short" }).slice(0, 2)}</span><b>{Number(d.slice(8))}</b></div>;
          })}
          {props.map((p) => {
            const mine = data.bookings.filter((b) => b.property_id === p.id);
            return [
              <div key={p.id + "n"} className="tl-name" title={p.name}><b>{p.name}</b><span className="muted small">{p.feeds.length ? p.feeds.map((f) => channelName(f.channel)).join(", ") : "No platforms connected"}</span></div>,
              <div key={p.id + "r"} className="tl-row" style={{ gridColumn: `2 / span ${days}`, width: days * CELL }}>
                {dates.map((d, i) => { const wd = new Date(d + "T00:00:00Z").getUTCDay(); return <span key={d} className={`tl-cell${wd === 0 || wd === 6 ? " we" : ""}${d === today ? " today" : ""}`} style={{ left: i * CELL }} />; })}
                {mine.map((b) => {
                  const start = Math.max(diff(from, b.check_in), -0.5) + 0.5, end = Math.min(diff(from, b.check_out), days - 0.5) + 0.5;
                  if (end <= 0 || start >= days) return null;
                  const left = Math.max(0, start) * CELL + 2, width = Math.max(10, (end - Math.max(0, start)) * CELL - 4);
                  const label = b.kind === "blocked" ? "Blocked" : b.guest_name || channelName(b.channel);
                  return (
                    <button key={b.id} className={`tl-bar${b.kind === "blocked" ? " blocked" : ""}${b.conflict ? " conflict" : ""}${sel?.id === b.id ? " sel" : ""}`}
                      style={{ left, width, background: b.kind === "blocked" ? undefined : colorOf(b) }} onClick={() => setSel(b)}
                      title={`${channelName(b.channel)} · ${label} · ${nice(b.check_in)} – ${nice(b.check_out)}`}>
                      {b.conflict && "⚠ "}{label}
                    </button>
                  );
                })}
              </div>,
            ];
          })}
        </div>
      </div>
      <div className="row small" style={{ gap: 12 }}>
        {[...PLATFORMS.filter((p) => used.has(p.key)).map((p) => [p.key, p.name, p.color] as const), ...(used.has("direct") ? [["direct", "Direct", SOURCE_COLORS.direct] as const] : [])].map(([k, n, c]) => (
          <span key={k} className="row" style={{ gap: 6 }}><span className="legend-dot" style={{ background: c }} />{n}</span>
        ))}
        <span className="row" style={{ gap: 6 }}><span className="legend-dot blocked" />Blocked</span>
        <span className="row" style={{ gap: 6 }}><span className="legend-dot" style={{ background: "transparent", outline: "2px solid var(--red)" }} />Double booking</span>
      </div>
      {sel && <BookingDetail b={sel} prop={props.find((p) => p.id === sel.property_id)} onClose={() => setSel(null)} onDeleted={() => { setSel(null); reload(); }} />}
    </section>
  );
}

function BookingDetail({ b, prop, onClose, onDeleted }: { b: Booking; prop?: Prop; onClose: () => void; onDeleted: () => void }) {
  const [err, setErr] = useState("");
  const nights = diff(b.check_in, b.check_out);
  return (
    <div className="panel" style={{ background: "var(--bg)" }}>
      <div className="row"><h3 className="grow">{b.kind === "blocked" ? "Blocked dates" : b.guest_name || "Booking"}</h3><button className="btn small" onClick={onClose}>Close</button></div>
      {b.conflict && <p className="callout bad">This stay overlaps another booking on the same listing.</p>}
      <dl className="facts">
        <dt>Listing</dt><dd>{prop?.name}</dd>
        <dt>Platform</dt><dd><span className="legend-dot" style={{ background: colorOf(b), marginRight: 6 }} />{channelName(b.channel)}{b.source === "hostaway" ? " (via Hostaway)" : b.source === "manual" ? " (added in TrustiHost)" : " (calendar link)"}</dd>
        <dt>Check-in</dt><dd>{nice(b.check_in, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</dd>
        <dt>Check-out</dt><dd>{nice(b.check_out, { weekday: "short", day: "numeric", month: "short", year: "numeric" })} · {nights} night{nights === 1 ? "" : "s"}</dd>
        {b.guests ? <><dt>Guests</dt><dd>{b.guests}</dd></> : null}
        {b.total ? <><dt>Total</dt><dd>{Number(b.total).toFixed(2)} {b.currency ?? ""}</dd></> : null}
        {b.note ? <><dt>Notes</dt><dd style={{ whiteSpace: "pre-wrap" }}>{b.note.slice(0, 300)}</dd></> : null}
      </dl>
      {b.source === "ical" && <p className="muted small">Booking sites only share dates through calendar links, so guest details aren&apos;t available here. Connect Hostaway to see names and prices.</p>}
      {err && <p className="callout">{err}</p>}
      {b.source === "manual" && <button className="btn small" style={{ alignSelf: "flex-start", color: "var(--red)" }} onClick={async () => {
        try { await api(`/api/channels/bookings/${b.id}`, { method: "DELETE" }); onDeleted(); } catch (e) { setErr((e as Error).message); }
      }}>Remove this {b.kind === "blocked" ? "block" : "booking"}</button>}
    </div>
  );
}

function AddBooking({ props, onDone }: { props: Prop[]; onDone: () => void }) {
  const t = iso(new Date());
  const [f, setF] = useState({ propertyId: props[0]?.id ?? "", kind: "booking", checkIn: t, checkOut: addDays(t, 2), guestName: "", note: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <form className="panel" style={{ background: "var(--bg)" }} onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try { await api("/api/channels/bookings", { body: f }); onDone(); } catch (x) { setErr((x as Error).message); setBusy(false); }
    }}>
      <div className="row">
        <div className="field grow"><label htmlFor="ab-p">Listing</label><select id="ab-p" value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value })}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div className="field" style={{ flex: "0 1 220px" }}><span className="flabel">Type</span>
          <div className="seg" role="group" aria-label="Type"><button type="button" aria-pressed={f.kind === "booking"} onClick={() => setF({ ...f, kind: "booking" })}>Direct booking</button><button type="button" aria-pressed={f.kind === "blocked"} onClick={() => setF({ ...f, kind: "blocked" })}>Block dates</button></div></div>
      </div>
      <div className="row">
        <div className="field" style={{ flex: "1 1 150px" }}><label htmlFor="ab-in">Check-in</label><input id="ab-in" type="date" value={f.checkIn} onChange={(e) => setF({ ...f, checkIn: e.target.value })} /></div>
        <div className="field" style={{ flex: "1 1 150px" }}><label htmlFor="ab-out">Check-out</label><input id="ab-out" type="date" value={f.checkOut} min={addDays(f.checkIn, 1)} onChange={(e) => setF({ ...f, checkOut: e.target.value })} /></div>
        {f.kind === "booking" && <div className="field grow"><label htmlFor="ab-g">Guest name</label><input id="ab-g" type="text" value={f.guestName} onChange={(e) => setF({ ...f, guestName: e.target.value })} /></div>}
      </div>
      <div className="field"><label htmlFor="ab-n">Note <span className="muted">(optional)</span></label><input id="ab-n" type="text" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder={f.kind === "blocked" ? "e.g. Owner stay, repairs" : "e.g. Booked by phone"} /></div>
      <p className="muted small">These dates are sent to every connected platform through your TrustiHost calendar links, so they can&apos;t be booked twice. Platforms usually pick changes up within a few hours.</p>
      {err && <p className="callout">{err}</p>}
      <button className="btn primary" style={{ alignSelf: "flex-start" }} disabled={busy || !f.propertyId}>{busy ? "Saving…" : f.kind === "blocked" ? "Block these dates" : "Add booking"}</button>
    </form>
  );
}

/* ---------------- connections ---------------- */

function Connections({ data, me, reload }: { data: Overview; me: Me; reload: () => void }) {
  return (
    <div className="list" style={{ gap: 12 }}>
      <p className="muted small">Each platform needs two links swapped: paste the platform&apos;s calendar link here so TrustiHost sees its bookings, and paste the TrustiHost link into the platform so it blocks dates booked elsewhere.</p>
      {data.properties.map((p) => <PropertyConnections key={p.id} p={p} me={me} reload={reload} />)}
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
    <section className="panel">
      <div className="row"><div className="grow"><h3>{p.name}</h3><p className="muted small">{p.city}{p.fromHostaway ? " · from Hostaway" : ""}{p.active ? "" : " · hidden from guests"}</p></div>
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
