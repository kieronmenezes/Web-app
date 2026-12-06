"use client";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import StaffGate, { type Account, type Me, type Services } from "@/components/StaffGate";
import { Ic, useSubGroups } from "@/components/AppShell";
import { api } from "@/components/client";

type Prop = { id: string; name: string; slug: string; city: string; address: string; notes: string; hostaway_id: string | null; active: boolean; recent_issues: number; open_issues: number; code?: string | null; kind: "property" | "room"; building: string;
  cover: string | null; channels: string[]; next: { check_in: string; guest_name: string | null; channel: string } | null };
type Repeat = { property: string; category: string; n: number };

/** The booking sites shown on each row: coloured when the home is linked, grey when it isn't. */
const SITES = [
  { key: "airbnb", name: "Airbnb", letter: "A", color: "#e0565b" },
  { key: "booking", name: "Booking.com", letter: "B", color: "#2f5fb3" },
  { key: "vrbo", name: "Vrbo", letter: "V", color: "#2b6cb0" },
];
/** Listings are whole homes ("properties") or hotel-style rooms. ?type=rooms shows rooms, ?type=all shows both. */
type Kind = "property" | "room" | "all";
const NOUN: Record<Kind, [string, string, string]> = { property: ["property", "properties", "Properties"], room: ["room", "rooms", "Rooms"], all: ["listing", "listings", "Listings"] };
const kindOf = (t: string | null): Kind => (t === "rooms" ? "room" : t === "all" ? "all" : "property");
const typeParam = (k: Kind) => (k === "room" ? "type=rooms" : k === "all" ? "type=all" : "");
const VIEWS: Record<string, { title: (n: string) => string; about: (n: string) => string; test: (p: Prop) => boolean }> = {
  all: { title: (n) => `All ${n}`, about: (n) => `Every ${n === "rooms" ? "room" : n === "listings" ? "listing" : "property"} you manage on TrustiHost. Each one has its own guest page and QR code, appears in your Channel Manager calendar, and can be passed on through Host Connect.`, test: () => true },
  live: { title: () => "Shown to guests", about: (n) => `${n[0].toUpperCase()}${n.slice(1)} guests can find with their QR code or stay code. These are the ones on your bill.`, test: (p) => p.active },
  hidden: { title: () => "Hidden from guests", about: (n) => `${n[0].toUpperCase()}${n.slice(1)} guests can't find and you don't pay for. Show one again any time and its QR code starts working straight away.`, test: (p) => !p.active },
  notes: { title: () => "Needs notes", about: (n) => `The guest assistant reads your notes to explain the Wi-Fi, boiler, bins and appliances. These ${n} don't have any yet.`, test: (p) => !p.notes.trim() },
  unlinked: { title: () => "No booking sites linked", about: (n) => `These ${n} aren't linked to Airbnb, Booking.com or Vrbo yet, so a booking on one site won't block the dates on the others.`, test: (p) => !p.channels.length && !p.hostaway_id },
};
const TILE = ["#0f3520", "#1d5a3a", "#8a6d2b", "#2c4a63", "#5b3a5e", "#7a3b2e", "#35593f"];
const tileColor = (s: string) => TILE[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % TILE.length];
const initials = (s: string) => s.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "•";
const shortDate = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export default function PropertiesPage() {
  return <StaffGate>{(me, services, account, refresh) => <main className="wrap"><div className="wide pp"><Suspense fallback={<p className="muted">Loading…</p>}><Properties me={me} services={services} account={account} refresh={refresh} /></Suspense></div></main>}</StaffGate>;
}

function Properties({ me, services, account, refresh }: { me: Me; services: Services; account: Account; refresh: () => void }) {
  const sp = useSearchParams();
  const view = VIEWS[sp.get("show") ?? ""] ? sp.get("show")! : "all";
  const town = sp.get("town") ?? "";
  const building = sp.get("building") ?? "";
  const kind = kindOf(sp.get("type"));
  const [one, many, Title] = NOUN[kind];
  const tp = typeParam(kind);
  const withType = (base: string, extra = "") => { const q = [tp, extra].filter(Boolean).join("&"); return q ? `${base}?${q}` : base; };
  const [list, setList] = useState<Prop[] | null>(null);
  const [repeats, setRepeats] = useState<Repeat[]>([]);
  const [err, setErr] = useState("");
  const [adding, setAdding] = useState(false);
  const [bulkAdd, setBulkAdd] = useState(false);
  const [filters, setFilters] = useState(false);
  const [syncMsg, setSyncMsg] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState("");
  const [bqr, setBqr] = useState<{ name: string; slug: string; code: string; rooms: number }[]>([]);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 5000); return () => clearTimeout(t); }, [toast]);

  const load = useCallback(() => api<{ properties: Prop[]; repeats: Repeat[] }>("/api/staff/properties")
    .then((d) => { setList(d.properties); setRepeats(d.repeats); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (kind === "room") api<{ buildings: { name: string; slug: string; code: string; rooms: number }[] }>("/api/staff/buildings").then((d) => setBqr(d.buildings)).catch(() => {}); }, [kind, list]);

  const everything = useMemo(() => list ?? [], [list]);
  const all = useMemo(() => everything.filter((p) => kind === "all" || (p.kind ?? "property") === kind), [everything, kind]);
  const towns = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of all) if (p.city.trim()) m.set(p.city.trim(), (m.get(p.city.trim()) ?? 0) + 1);
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  }, [all]);
  const buildings = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of all) if (p.kind === "room" && p.building.trim()) m.set(p.building.trim(), (m.get(p.building.trim()) ?? 0) + 1);
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  }, [all]);
  useSubGroups([
    ...(buildings.length ? [{ title: "Buildings", items: buildings.map(([c, n]) => ({ href: withType("/staff/properties", `building=${encodeURIComponent(c)}`), label: c, icon: "properties", n, match: (_p: string, sq: URLSearchParams) => sq.get("building") === c })) }] : []),
    ...(towns.length ? [{ title: "Towns", items: towns.map(([c, n]) => ({ href: withType("/staff/properties", `town=${encodeURIComponent(c)}`), label: c, icon: "pin", n, match: (_p: string, sq: URLSearchParams) => sq.get("town") === c })) }] : []),
  ], JSON.stringify([towns, buildings, kind]));

  const v = VIEWS[view];
  const inView = all.filter((p) => (building ? p.building.trim() === building : town ? p.city.trim() === town : v.test(p)));
  const shown = inView.filter((p) => !q.trim() || `${p.name} ${p.building} ${p.city} ${p.address}`.toLowerCase().includes(q.trim().toLowerCase()));
  const noNotes = all.filter(VIEWS.notes.test).length, unlinked = all.filter(VIEWS.unlinked.test).length;

  async function sync() {
    setSyncing(true); setSyncMsg("");
    try {
      const r = await api<{ total: number; added: number; updated: number; fields: number; photos: { id: string; name: string; waiting: number }[] }>("/api/staff/properties/sync", { method: "POST" });
      const head = `Synced ${r.total} Hostaway ${r.total === 1 ? "listing" : "listings"}: ${r.added} added, ${r.updated} updated, ${r.fields} details filled in.`;
      setSyncMsg(head); load();
      let copied = 0, failed = 0;
      for (const [i, p] of r.photos.entries()) {
        for (let round = 0; round < 20; round++) {
          setSyncMsg(`${head} Copying photos for ${p.name} (${i + 1} of ${r.photos.length})…`);
          const x = await api<{ added: number; left: number; failed: number }>("/api/staff/properties/sync/photos", { method: "POST", body: { id: p.id } });
          copied += x.added; failed += x.failed;
          if (!x.left) break;
        }
      }
      setSyncMsg(`${head}${r.photos.length ? ` Copied ${copied} ${copied === 1 ? "photo" : "photos"}.` : " No new photos."}${failed ? ` ${failed} couldn't be downloaded.` : ""} Details you'd already typed here were kept.`);
      load();
    }
    catch (e) { setSyncMsg((e as Error).message); }
    finally { setSyncing(false); }
  }

  const chips: [string, string][] = [[withType("/staff/properties"), "All"], [withType("/staff/properties", "show=live"), "Shown to guests"], [withType("/staff/properties", "show=hidden"), "Hidden"], [withType("/staff/properties", "show=notes"), "Needs notes"], [withType("/staff/properties", "show=unlinked"), "No sites linked"],
    ...buildings.map(([c]) => [withType("/staff/properties", `building=${encodeURIComponent(c)}`), c] as [string, string]),
    ...towns.map(([c]) => [withType("/staff/properties", `town=${encodeURIComponent(c)}`), c] as [string, string])];
  const current = building ? withType("/staff/properties", `building=${encodeURIComponent(building)}`) : town ? withType("/staff/properties", `town=${encodeURIComponent(town)}`) : view === "all" ? withType("/staff/properties") : withType("/staff/properties", `show=${view}`);
  const kinds: [Kind, string, number][] = [["property", "Properties", everything.filter((p) => p.kind !== "room").length], ["room", "Rooms", everything.filter((p) => p.kind === "room").length], ["all", "All listings", everything.length]];

  return (<>
    <nav className="pp-kinds" aria-label="Type of listing">{kinds.map(([k, label, n]) => <Link key={k} href={k === "property" ? "/staff/properties" : `/staff/properties?${typeParam(k)}`} aria-current={k === kind ? "page" : undefined}>{label}<span>{n}</span></Link>)}</nav>
    <header className="pp-head">
      <div className="pp-title">
        <h1>{building || town || (view === "all" ? (kind === "all" ? "All listings" : Title) : v.title(many))}</h1>
        <p className="muted">{building ? `Your rooms at ${building}.` : town ? `Your ${many} in ${town}.` : kind === "room" && view === "all" ? "Rooms you let out one at a time, like in a hotel, B&B or guest house. Each room has its own guest page and QR code, and appears in your Channel Manager calendar." : kind === "property" && view === "all" ? "Whole apartments and houses you let out. Each one has its own guest page and QR code, appears in your Channel Manager calendar, and can be passed on through Host Connect." : v.about(many)}</p>
        <p className="pp-links small"><Link href="/channels">Open the calendar</Link><Link href="/staff">Maintenance jobs</Link>{me.is_admin && <Link href="/connect?tab=pass">Pass on a booking</Link>}</p>
      </div>
    </header>

    {list && list.length > 0 && view !== "notes" && noNotes > 0 ? (
      <div className="pp-banner"><Ic n="note" /><div><b>Help the assistant answer your guests</b><p>{noNotes} {noNotes === 1 ? `${one} has` : `${many} have`} no notes yet, so guests can&apos;t get help with the Wi-Fi, boiler or bins.</p></div><Link href={withType("/staff/properties", "show=notes")} className="pp-banner-btn">Review {many}</Link></div>
    ) : list && list.length > 0 && view !== "unlinked" && unlinked > 0 ? (
      <div className="pp-banner"><Ic n="link" /><div><b>Prevent double bookings</b><p>{unlinked} {unlinked === 1 ? `${one} isn't` : `${many} aren't`} linked to a booking site yet. Link them so a booking on one site blocks the dates everywhere.</p></div><Link href="/channels?view=connections" className="pp-banner-btn">Link sites</Link></div>
    ) : null}

    {me.is_admin && !account.isOwner && <HostawayConnect account={account} onChange={refresh} />}
    {!services.hostaway && me.is_admin && account.isOwner && (
      <div className="banner">
        <p><b>Hostaway isn&apos;t connected yet.</b> This version of the site is missing: {services.hostawayCheck?.missing.join(" and ") || "HOSTAWAY_ACCOUNT_ID and HOSTAWAY_API_KEY"}.</p>
        <p style={{ marginTop: 6 }}>{services.hostawayCheck?.found.length
          ? <>Hostaway settings it can see: {services.hostawayCheck.found.join(", ")}. Rename the one that&apos;s wrong in Vercel so the names match exactly, then redeploy.</>
          : <>It can&apos;t see any Hostaway settings. In Vercel, check they&apos;re saved for <b>Production</b>, then go to Deployments → ⋯ → Redeploy.</>}</p>
      </div>
    )}
    {kind === "room" && (() => {
      const bs = building ? bqr.filter((b) => b.name.toLowerCase() === building.toLowerCase()) : bqr;
      return bs.length > 0 && <section className="panel pp-bqr"><h3>{building ? "One QR code for every room" : "Building QR codes"}</h3>
        <p className="muted small">Print one sign per building. Guests scan it, tap their room, and report the problem for that room. The Guest maintenance view has them too.</p>
        {bs.map((b) => <div key={b.slug} className="pp-bqr-row">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/qr/building/${b.slug}`} alt={`QR code for ${b.name}`} width={56} height={56} loading="lazy" />
          <span className="grow"><b>{b.name}</b><span className="muted small">{b.rooms} room{b.rooms === 1 ? "" : "s"} · Stay code <b className="mono">{b.code}</b></span></span>
          <a className="btn small" href={`/api/qr/building/${b.slug}?download`}>QR code</a>
          <a className="btn small" href={`/sign/building/${b.slug}`} target="_blank" rel="noopener">Print sign</a>
        </div>)}
      </section>;
    })()}
    {syncMsg && <p className="callout">{syncMsg}</p>}
    {err && <p className="callout">{err}</p>}
    {repeats.length > 0 && (
      <section className="panel">
        <h3>Recurring problems (last 30 days)</h3>
        <ul style={{ margin: 0, paddingLeft: 18 }}>{repeats.map((r) => <li key={r.property + r.category}><b>{r.property}</b>: {r.n} {r.category.toLowerCase()} reports. Worth fixing the root cause.</li>)}</ul>
      </section>
    )}

    <div className="pp-bar">
      <button className={`pp-filter${filters ? " on" : ""}`} onClick={() => setFilters(!filters)} aria-expanded={filters}><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M4 6h16M7 12h10M10 18h4" /></svg>Filter{(view !== "all" || town || building) && <b className="pp-dot" />}</button>
      <span className="grow" />
      {me.is_admin && services.hostaway && <button className="pp-ghost" disabled={syncing} onClick={sync}>{syncing ? "Syncing…" : "Sync from Hostaway"}</button>}
      {me.is_admin && <button className="pp-add" onClick={() => setAdding(!adding)}>{adding ? "Close" : kind === "room" ? "+ Add rooms" : kind === "all" ? "+ Add listing" : "+ Add property"}</button>}
    </div>
    {filters && <div className="pp-chips">{chips.map(([href, label]) => <Link key={href} href={href} className="chip" aria-pressed={href === current}>{label}</Link>)}</div>}
    {me.is_admin && adding && (kind === "room"
      ? <AddRooms account={account} buildings={buildings.map(([b]) => b)} defaultBuilding={building} onAdded={(names) => { setToast(names.length === 1 ? `Added ${names[0]}. Its QR code is ready.` : `Added ${names.length} rooms. Their QR codes are ready.`); load(); }} />
      : <QuickAdd account={account} onAdded={(names) => { setToast(names.length === 1 ? `Added ${names[0]}. Its QR code is ready.` : `Added ${names.length} properties. Their QR codes are ready.`); load(); }} bulk={bulkAdd} setBulk={setBulkAdd} />)}
    {toast && <p className="callout ok" role="status">{toast}</p>}

    <label className="pp-search"><Ic n="search" s={22} /><input type="search" placeholder={kind === "room" ? "Room, building or town" : "Name, town or address"} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${many}`} /></label>

    {list === null ? <p className="muted">Loading…</p> : all.length === 0 ? (
      <div className="empty">No {many} yet. {me.is_admin ? (kind === "room" ? "Press + Add rooms to add the rooms in your hotel, B&B or guest house. Add a whole building at once, e.g. rooms 101 to 110. Each room gets its own QR code for guests." : "Press + Add property, or sync from Hostaway. Each property gets its own QR code for guests.") : "Ask an admin to add them."}</div>
    ) : (<>
      {me.is_admin && picked.size > 0 && <BulkBar ids={[...picked]} list={all} onDone={(msg) => { setPicked(new Set()); setToast(msg); load(); }} onClear={() => setPicked(new Set())} />}
      <div className="pp-list">
        <div className="pp-lhead">
          {me.is_admin && <input type="checkbox" aria-label="Select all" checked={shown.length > 0 && shown.every((p) => picked.has(p.id))} onChange={(e) => setPicked(e.target.checked ? new Set(shown.map((p) => p.id)) : new Set())} />}
          <span className="grow">{shown.length} {shown.length === 1 ? one : many}</span>
          <span className="muted small pp-hide-sm">{all.filter((p) => p.active).length} shown to guests · {all.filter((p) => !p.active).length} hidden</span>
        </div>
        {shown.map((p) => (
          <div key={p.id} className={`pp-item${p.active ? "" : " off"}${picked.has(p.id) ? " picked" : ""}`}>
            <div className="pp-row">
              {me.is_admin && <input type="checkbox" aria-label={`Select ${p.name}`} checked={picked.has(p.id)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(p.id); else n.delete(p.id); setPicked(n); }} />}
              <Link className="pp-open" href={`/staff/properties/${p.id}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.cover ? <img className="pp-thumb" src={p.cover} alt="" /> : <span className="pp-thumb" style={{ background: tileColor(p.name) }} aria-hidden="true">{initials(p.name)}</span>}
                <span className="pp-name">
                  <b>{p.name}</b>
                  <span className="muted small">{[p.kind === "room" && kind !== "room" ? "Room" : "", p.kind === "room" && !building && !p.name.startsWith(p.building) ? p.building : "", p.city, p.address].filter(Boolean).join(" · ") || "No address yet"}</span>
                  <span className="pp-pills">
                    {!p.active && <em className="pp-pill grey">Hidden</em>}
                    {!p.notes.trim() && <em className="pp-pill amber">Needs notes</em>}
                    {p.open_issues > 0 && <em className="pp-pill red">{p.open_issues} open job{p.open_issues === 1 ? "" : "s"}</em>}
                    {p.next && <em className="pp-pill green">{p.next.check_in <= new Date().toISOString().slice(0, 10) ? "Guest staying now" : `Next guest ${shortDate(p.next.check_in)}`}</em>}
                  </span>
                </span>
              </Link>
              <span className="pp-sites">
                {SITES.map((x) => { const on = p.channels.includes(x.key); return <i key={x.key} className={on ? "on" : ""} style={on ? { background: x.color } : undefined} title={`${x.name}: ${on ? "linked" : "not linked"}`}>{x.letter}</i>; })}
                {p.hostaway_id && <i className="on" style={{ background: "#f28c28" }} title="Imported from Hostaway">H</i>}
              </span>
              {me.is_admin && <ShowToggle p={p} onChange={load} />}
              <Link className="pp-chev" href={`/staff/properties/${p.id}`} aria-label={`Open ${p.name}`}><Ic n="chev" s={18} /></Link>
            </div>
          </div>
        ))}
        {shown.length === 0 && <p className="muted small pp-none">{q.trim() ? <>No {many} match &quot;{q}&quot;.</> : "Nothing here right now."}</p>}
      </div>
      {!account.isOwner && <p className="muted small">You pay £{(account.pricePence / 100).toFixed(2)} a {account.billingInterval === "year" ? "year" : "month"} for each listing shown to guests. Switch one to Hidden if you don&apos;t want to pay for it.</p>}
    </>)}
  </>);
}

/** One-tap switch for whether guests can find a listing (and whether it's billed). */
function ShowToggle({ p, onChange }: { p: Prop; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <label className="pl-toggle" title={p.active ? "Guests can find this listing" : "Hidden from guests"}>
      <input type="checkbox" role="switch" checked={p.active} disabled={busy} onChange={async (e) => {
        setBusy(true);
        try { await api(`/api/staff/properties/${p.id}`, { method: "PATCH", body: { active: e.target.checked } }); onChange(); } finally { setBusy(false); }
      }} />
      <span className="pl-switch" aria-hidden="true" />
      <span className="small">{p.active ? "Shown to guests" : "Hidden"}</span>
    </label>
  );
}

/** Always-visible add bar: type a name and press Add. "Add several" takes one property per line. */
function QuickAdd({ account, onAdded, bulk, setBulk }: { account: Account; onAdded: (names: string[]) => void; bulk: boolean; setBulk: (b: boolean) => void }) {
  const [name, setName] = useState(""); const [city, setCity] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(""); const [err, setErr] = useState("");
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const [n, ...rest] = l.split(","); return { name: n.trim(), city: rest.join(",").trim() }; }).filter((x) => x.name);
  const price = !account.isOwner ? ` Each one shown to guests is £${(account.pricePence / 100).toFixed(2)} a ${account.billingInterval === "year" ? "year" : "month"}.` : "";
  async function addOne(e: React.FormEvent) {
    e.preventDefault(); if (!name.trim()) return;
    setBusy("one"); setErr("");
    try { await api("/api/staff/properties", { body: { name: name.trim(), city: city.trim() } }); onAdded([name.trim()]); setName(""); setCity(""); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(""); }
  }
  async function addMany() {
    setBusy("many"); setErr(""); const done: string[] = [];
    for (const l of lines) {
      try { await api("/api/staff/properties", { body: l }); done.push(l.name); }
      catch (x) { setErr(`Added ${done.length}. Stopped at "${l.name}": ${(x as Error).message}`); break; }
    }
    if (done.length) onAdded(done);
    if (done.length === lines.length) { setText(""); setBulk(false); }
    setBusy("");
  }
  return (
    <section className="panel pl-add">
      {!bulk ? (
        <form className="pl-add-row" onSubmit={addOne}>
          <div className="field grow" style={{ minWidth: 180 }}><label htmlFor="qa-name">Add a property</label><input id="qa-name" type="text" placeholder="Name guests will recognise, e.g. Camden Loft" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="field" style={{ flex: "0 1 170px" }}><label htmlFor="qa-city">City <span className="muted">(optional)</span></label><input id="qa-city" type="text" value={city} onChange={(e) => setCity(e.target.value)} /></div>
          <button className="btn primary" disabled={!!busy || !name.trim()}>{busy ? "Adding…" : "+ Add"}</button>
        </form>
      ) : (
        <div className="field">
          <label htmlFor="qa-many">Add several properties: one per line, with the city after a comma</label>
          <textarea id="qa-many" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={"Camden Loft, London\nSea View Cottage, Brighton\nHarbour Flat 2, Whitby"} />
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn primary" disabled={!!busy || !lines.length} onClick={addMany}>{busy ? "Adding…" : `Add ${lines.length || ""} propert${lines.length === 1 ? "y" : "ies"}`}</button>
            <button type="button" className="btn" onClick={() => setBulk(false)}>Cancel</button>
          </div>
        </div>
      )}
      {err && <p className="callout">{err}</p>}
      <p className="muted small">{bulk ? "" : <><button type="button" className="linkish" onClick={() => setBulk(true)}>Add several at once</button> · </>}Add the address and notes for the assistant afterwards with <b>Edit &amp; QR code</b>.{price}</p>
    </section>
  );
}

/** Turns "101-110, 201, Garden Suite" into room names. Plain numbers become "Room 101". */
function roomLabels(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/[,\n]/).map((x) => x.trim()).filter(Boolean)) {
    const r = part.match(/^(?:room\s*)?(\d{1,5})\s*(?:-|–|to)\s*(\d{1,5})$/i);
    if (r) { const [a, b] = [Number(r[1]), Number(r[2])]; if (b >= a && b - a < 200) for (let i = a; i <= b; i++) out.push(`Room ${String(i).padStart(r[1].length, "0")}`); continue; }
    out.push(/^\d+[a-z]?$/i.test(part) ? `Room ${part}` : part);
  }
  return [...new Set(out)].slice(0, 200);
}

/** Add one room or a whole building's worth (e.g. rooms 101 to 110) in one go. */
function AddRooms({ account, buildings, defaultBuilding, onAdded }: { account: Account; buildings: string[]; defaultBuilding: string; onAdded: (names: string[]) => void }) {
  const [building, setBuilding] = useState(defaultBuilding || buildings[0] || ""); const [city, setCity] = useState("");
  const [rooms, setRooms] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const labels = roomLabels(rooms);
  const names = labels.map((l) => (building.trim() ? `${building.trim()} · ${l}` : l));
  const price = !account.isOwner ? ` Each room shown to guests is £${(account.pricePence / 100).toFixed(2)} a ${account.billingInterval === "year" ? "year" : "month"}.` : "";
  async function add(e: React.FormEvent) {
    e.preventDefault(); if (!names.length) return;
    setBusy(true); setErr(""); const done: string[] = [];
    for (const name of names) {
      try { await api("/api/staff/properties", { body: { name, city: city.trim(), kind: "room", building: building.trim() } }); done.push(name); }
      catch (x) { setErr(`Added ${done.length}. Stopped at "${name}": ${(x as Error).message}`); break; }
    }
    if (done.length) onAdded(done);
    if (done.length === names.length) setRooms("");
    setBusy(false);
  }
  return (
    <form className="panel pl-add" onSubmit={add}>
      <div className="pl-add-row">
        <div className="field grow" style={{ minWidth: 180 }}><label htmlFor="ar-building">Building</label><input id="ar-building" type="text" list="ar-buildings" placeholder="Hotel, B&B or house name, e.g. Harbour Hotel" value={building} onChange={(e) => setBuilding(e.target.value)} />
          <datalist id="ar-buildings">{buildings.map((b) => <option key={b} value={b} />)}</datalist></div>
        <div className="field" style={{ flex: "0 1 170px" }}><label htmlFor="ar-city">City <span className="muted">(optional)</span></label><input id="ar-city" type="text" value={city} onChange={(e) => setCity(e.target.value)} /></div>
      </div>
      <div className="field"><label htmlFor="ar-rooms">Rooms</label><input id="ar-rooms" type="text" placeholder="e.g. 101-110, 201, Garden Suite" value={rooms} onChange={(e) => setRooms(e.target.value)} />
        <span className="muted small">Type a range like 101-110 to add several at once, separated by commas.</span></div>
      {names.length > 0 && <p className="small">Adds: {names.slice(0, 4).join(", ")}{names.length > 4 ? ` and ${names.length - 4} more` : ""}</p>}
      <div className="row" style={{ gap: 8 }}><button className="btn primary" disabled={busy || !names.length}>{busy ? "Adding…" : names.length > 1 ? `Add ${names.length} rooms` : "+ Add room"}</button></div>
      {err && <p className="callout">{err}</p>}
      <p className="muted small">Each room gets its own guest page and QR code. Add notes for the assistant afterwards with <b>Edit &amp; QR code</b>.{price}</p>
    </form>
  );
}

/** Actions for the listings ticked in the list. */
function BulkBar({ ids, list, onDone, onClear }: { ids: string[]; list: Prop[]; onDone: (msg: string) => void; onClear: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(""); const [err, setErr] = useState("");
  const names = list.filter((p) => ids.includes(p.id)).map((p) => p.name);
  const run = async (what: "delete" | "hide" | "show") => {
    setBusy(what); setErr(""); let n = 0;
    for (const id of ids) {
      try {
        if (what === "delete") await api(`/api/staff/properties/${id}`, { method: "DELETE" });
        else await api(`/api/staff/properties/${id}`, { method: "PATCH", body: { active: what === "show" } });
        n++;
      } catch (e) { setErr((e as Error).message); break; }
    }
    setBusy("");
    if (n) onDone(what === "delete" ? `Deleted ${n} listing${n === 1 ? "" : "s"}.` : what === "hide" ? `Hid ${n} listing${n === 1 ? "" : "s"} from guests.` : `${n} listing${n === 1 ? " is" : "s are"} shown to guests again.`);
  };
  return (
    <div className="pl-bulk" role="region" aria-label="Selected listings">
      <b>{ids.length} selected</b>
      {!confirm ? <div className="row" style={{ gap: 6 }}>
        <button className="btn small" disabled={!!busy} onClick={() => run("show")}>Show to guests</button>
        <button className="btn small" disabled={!!busy} onClick={() => run("hide")}>Hide from guests</button>
        <button className="btn small pl-danger" disabled={!!busy} onClick={() => setConfirm(true)}>Delete…</button>
        <button className="btn small" onClick={onClear}>Clear</button>
      </div> : <div className="field" style={{ gap: 8 }}>
        <p className="small"><b>Delete {ids.length} listing{ids.length === 1 ? "" : "s"}?</b> {names.slice(0, 5).join(", ")}{names.length > 5 ? ` and ${names.length - 5} more` : ""}. Their reports, chats and photos are removed too, and their QR codes stop working. This can&apos;t be undone.</p>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn small pl-danger" disabled={!!busy} onClick={() => run("delete")}>{busy === "delete" ? "Deleting…" : `Yes, delete ${ids.length}`}</button>
          <button className="btn small" onClick={() => setConfirm(false)}>Cancel</button>
        </div>
      </div>}
      {err && <p className="small">{err}</p>}
    </div>
  );
}

function HostawayConnect({ account, onChange }: { account: Account; onChange: () => void }) {
  const [open, setOpen] = useState(!account.hostawayConnected);
  const [id, setId] = useState(account.hostawayAccountId ?? "");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async (body: Record<string, unknown>) => {
    setBusy(true); setErr("");
    try { await api("/api/staff/hostaway", { body }); setKey(""); setOpen(false); onChange(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (account.hostawayConnected && !open) return (
    <div className="row small muted">
      <span>Hostaway connected (Account ID {account.hostawayAccountId}).</span>
      <button className="btn small" onClick={() => setOpen(true)}>Change</button>
      <button className="btn small" disabled={busy} onClick={() => save({ disconnect: true })}>Disconnect</button>
    </div>
  );
  return (
    <form className="panel" onSubmit={(e) => { e.preventDefault(); save({ accountId: id, apiKey: key }); }}>
      <h3>Connect Hostaway</h3>
      <p className="muted small">Import your listings automatically. In Hostaway, go to Settings → Hostaway API → Create, then copy the Account ID and API key here. Your key is stored encrypted and is never shown again.</p>
      <div className="row">
        <div className="field" style={{ flex: "0 1 200px" }}><label htmlFor="ha-id">Account ID</label><input id="ha-id" type="text" inputMode="numeric" value={id} onChange={(e) => setId(e.target.value)} /></div>
        <div className="field grow"><label htmlFor="ha-key">API key</label><input id="ha-key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></div>
      </div>
      {err && <p className="callout">{err}</p>}
      <div className="row">
        <button className="btn primary" disabled={busy || !id.trim() || !key.trim()}>{busy ? "Saving…" : "Save and connect"}</button>
        {account.hostawayConnected && <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>}
      </div>
    </form>
  );
}
