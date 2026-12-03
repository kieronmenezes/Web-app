"use client";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import StaffGate, { type Account, type Me, type Services } from "@/components/StaffGate";
import { Ic, useSubGroups } from "@/components/AppShell";
import { api } from "@/components/client";

type Prop = { id: string; name: string; slug: string; city: string; address: string; notes: string; hostaway_id: string | null; active: boolean; recent_issues: number; open_issues: number; code?: string | null;
  channels: string[]; next: { check_in: string; guest_name: string | null; channel: string } | null };
type Repeat = { property: string; category: string; n: number };

/** The booking sites shown on each row: coloured when the home is linked, grey when it isn't. */
const SITES = [
  { key: "airbnb", name: "Airbnb", letter: "A", color: "#e0565b" },
  { key: "booking", name: "Booking.com", letter: "B", color: "#2f5fb3" },
  { key: "vrbo", name: "Vrbo", letter: "V", color: "#2b6cb0" },
];
const VIEWS: Record<string, { title: string; about: string; test: (p: Prop) => boolean }> = {
  all: { title: "All properties", about: "Every home you manage on TrustiHost. Each one has its own guest page and QR code, appears in your Channel Manager calendar, and can be passed on through Host Connect.", test: () => true },
  live: { title: "Shown to guests", about: "Homes guests can find with their QR code or stay code. These are the ones on your bill.", test: (p) => p.active },
  hidden: { title: "Hidden from guests", about: "Homes guests can't find and you don't pay for. Show one again any time and its QR code starts working straight away.", test: (p) => !p.active },
  notes: { title: "Needs notes", about: "The guest assistant reads your notes to explain the Wi-Fi, boiler, bins and appliances. These homes don't have any yet.", test: (p) => !p.notes.trim() },
  unlinked: { title: "No booking sites linked", about: "These homes aren't linked to Airbnb, Booking.com or Vrbo yet, so a booking on one site won't block the dates on the others.", test: (p) => !p.channels.length && !p.hostaway_id },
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
  const [list, setList] = useState<Prop[] | null>(null);
  const [repeats, setRepeats] = useState<Repeat[]>([]);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [bulkAdd, setBulkAdd] = useState(false);
  const [filters, setFilters] = useState(false);
  const [syncMsg, setSyncMsg] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState("");
  const [q, setQ] = useState("");
  const [del, setDel] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 5000); return () => clearTimeout(t); }, [toast]);

  const load = useCallback(() => api<{ properties: Prop[]; repeats: Repeat[] }>("/api/staff/properties")
    .then((d) => { setList(d.properties); setRepeats(d.repeats); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const all = list ?? [];
  const towns = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of all) if (p.city.trim()) m.set(p.city.trim(), (m.get(p.city.trim()) ?? 0) + 1);
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  }, [all]);
  useSubGroups(towns.length ? [{ title: "Towns", items: towns.map(([c, n]) => ({ href: `/staff/properties?town=${encodeURIComponent(c)}`, label: c, icon: "pin", n, match: (_p, sq) => sq.get("town") === c })) }] : [], JSON.stringify(towns));

  const v = VIEWS[view];
  const inView = all.filter((p) => (town ? p.city.trim() === town : v.test(p)));
  const shown = inView.filter((p) => !q.trim() || `${p.name} ${p.city} ${p.address}`.toLowerCase().includes(q.trim().toLowerCase()));
  const noNotes = all.filter(VIEWS.notes.test).length, unlinked = all.filter(VIEWS.unlinked.test).length;

  async function sync() {
    setSyncing(true); setSyncMsg("");
    try { const r = await api<{ total: number; added: number; updated: number }>("/api/staff/properties/sync", { method: "POST" }); setSyncMsg(`Synced ${r.total} Hostaway listings: ${r.added} added, ${r.updated} updated.`); load(); }
    catch (e) { setSyncMsg((e as Error).message); }
    finally { setSyncing(false); }
  }

  const chips: [string, string][] = [["/staff/properties", "All"], ["/staff/properties?show=live", "Shown to guests"], ["/staff/properties?show=hidden", "Hidden"], ["/staff/properties?show=notes", "Needs notes"], ["/staff/properties?show=unlinked", "No sites linked"], ...towns.map(([c]) => [`/staff/properties?town=${encodeURIComponent(c)}`, c] as [string, string])];
  const current = town ? `/staff/properties?town=${encodeURIComponent(town)}` : view === "all" ? "/staff/properties" : `/staff/properties?show=${view}`;

  return (<>
    <header className="pp-head">
      <div className="pp-title">
        <h1>{town || v.title}</h1>
        <p className="muted">{town ? `Your homes in ${town}.` : v.about}</p>
        <p className="pp-links small"><Link href="/channels">Open the calendar</Link><Link href="/staff">Maintenance jobs</Link>{me.is_admin && <Link href="/connect?tab=pass">Pass on a booking</Link>}</p>
      </div>
    </header>

    {list && list.length > 0 && view !== "notes" && noNotes > 0 ? (
      <div className="pp-banner"><Ic n="note" /><div><b>Help the assistant answer your guests</b><p>{noNotes} home{noNotes === 1 ? " has" : "s have"} no notes yet, so guests can&apos;t get help with the Wi-Fi, boiler or bins.</p></div><Link href="/staff/properties?show=notes" className="pp-banner-btn">Review homes</Link></div>
    ) : list && list.length > 0 && view !== "unlinked" && unlinked > 0 ? (
      <div className="pp-banner"><Ic n="link" /><div><b>Prevent double bookings</b><p>{unlinked} home{unlinked === 1 ? " isn't" : "s aren't"} linked to a booking site yet. Link them so a booking on one site blocks the dates everywhere.</p></div><Link href="/channels?view=connections" className="pp-banner-btn">Link sites</Link></div>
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
    {syncMsg && <p className="callout">{syncMsg}</p>}
    {err && <p className="callout">{err}</p>}
    {repeats.length > 0 && (
      <section className="panel">
        <h3>Recurring problems (last 30 days)</h3>
        <ul style={{ margin: 0, paddingLeft: 18 }}>{repeats.map((r) => <li key={r.property + r.category}><b>{r.property}</b>: {r.n} {r.category.toLowerCase()} reports. Worth fixing the root cause.</li>)}</ul>
      </section>
    )}

    <div className="pp-bar">
      <button className={`pp-filter${filters ? " on" : ""}`} onClick={() => setFilters(!filters)} aria-expanded={filters}><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M4 6h16M7 12h10M10 18h4" /></svg>Filter{(view !== "all" || town) && <b className="pp-dot" />}</button>
      <span className="grow" />
      {me.is_admin && services.hostaway && <button className="pp-ghost" disabled={syncing} onClick={sync}>{syncing ? "Syncing…" : "Sync from Hostaway"}</button>}
      {me.is_admin && <button className="pp-add" onClick={() => setAdding(!adding)}>{adding ? "Close" : "+ Add property"}</button>}
    </div>
    {filters && <div className="pp-chips">{chips.map(([href, label]) => <Link key={href} href={href} className="chip" aria-pressed={href === current}>{label}</Link>)}</div>}
    {me.is_admin && adding && <QuickAdd account={account} onAdded={(names) => { setToast(names.length === 1 ? `Added ${names[0]}. Its QR code is ready.` : `Added ${names.length} properties. Their QR codes are ready.`); load(); }} bulk={bulkAdd} setBulk={setBulkAdd} />}
    {toast && <p className="callout ok" role="status">{toast}</p>}

    <label className="pp-search"><Ic n="search" s={22} /><input type="search" placeholder="Property name, town or address" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search properties" /></label>

    {list === null ? <p className="muted">Loading…</p> : list.length === 0 ? (
      <div className="empty">No properties yet. {me.is_admin ? "Press + Add property, or sync from Hostaway. Each property gets its own QR code for guests." : "Ask an admin to add them."}</div>
    ) : (<>
      {me.is_admin && picked.size > 0 && <BulkBar ids={[...picked]} list={list} onDone={(msg) => { setPicked(new Set()); setToast(msg); load(); }} onClear={() => setPicked(new Set())} />}
      <div className="pp-list">
        <div className="pp-lhead">
          {me.is_admin && <input type="checkbox" aria-label="Select all" checked={shown.length > 0 && shown.every((p) => picked.has(p.id))} onChange={(e) => setPicked(e.target.checked ? new Set(shown.map((p) => p.id)) : new Set())} />}
          <span className="grow">{shown.length} propert{shown.length === 1 ? "y" : "ies"}</span>
          <span className="muted small pp-hide-sm">{all.filter((p) => p.active).length} shown to guests · {all.filter((p) => !p.active).length} hidden</span>
        </div>
        {shown.map((p) => (
          <div key={p.id} className={`pp-item${p.active ? "" : " off"}${picked.has(p.id) ? " picked" : ""}${open === p.id ? " open" : ""}`}>
            <div className="pp-row">
              {me.is_admin && <input type="checkbox" aria-label={`Select ${p.name}`} checked={picked.has(p.id)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(p.id); else n.delete(p.id); setPicked(n); }} />}
              <button className="pp-open" onClick={() => { setOpen(open === p.id ? null : p.id); setDel(null); }} aria-expanded={open === p.id}>
                <span className="pp-thumb" style={{ background: tileColor(p.name) }} aria-hidden="true">{initials(p.name)}</span>
                <span className="pp-name">
                  <b>{p.name}</b>
                  <span className="muted small">{[p.city, p.address].filter(Boolean).join(" · ") || "No address yet"}</span>
                  <span className="pp-pills">
                    {!p.active && <em className="pp-pill grey">Hidden</em>}
                    {!p.notes.trim() && <em className="pp-pill amber">Needs notes</em>}
                    {p.open_issues > 0 && <em className="pp-pill red">{p.open_issues} open job{p.open_issues === 1 ? "" : "s"}</em>}
                    {p.next && <em className="pp-pill green">{p.next.check_in <= new Date().toISOString().slice(0, 10) ? "Guest staying now" : `Next guest ${shortDate(p.next.check_in)}`}</em>}
                  </span>
                </span>
              </button>
              <span className="pp-sites">
                {SITES.map((x) => { const on = p.channels.includes(x.key); return <i key={x.key} className={on ? "on" : ""} style={on ? { background: x.color } : undefined} title={`${x.name}: ${on ? "linked" : "not linked"}`}>{x.letter}</i>; })}
                {p.hostaway_id && <i className="on" style={{ background: "#f28c28" }} title="Imported from Hostaway">H</i>}
              </span>
              {me.is_admin && <ShowToggle p={p} onChange={load} />}
              <button className="pp-chev" onClick={() => { setOpen(open === p.id ? null : p.id); setDel(null); }} aria-label={open === p.id ? `Close ${p.name}` : `Open ${p.name}`}><Ic n="chev" s={18} /></button>
            </div>
            {open === p.id && (
              <div className="pp-detail">
                <PropDetail p={p} canEdit={me.is_admin} onSaved={load} />
                {me.is_admin && (del === p.id
                  ? <DeleteProperty p={p} onDone={(msg) => { setDel(null); setOpen(null); setToast(msg); load(); }} onCancel={() => setDel(null)} />
                  : <button className="btn small pl-del" style={{ alignSelf: "flex-start" }} onClick={() => setDel(p.id)}>Delete this property…</button>)}
              </div>
            )}
          </div>
        ))}
        {shown.length === 0 && <p className="muted small pp-none">{q.trim() ? <>No properties match &quot;{q}&quot;.</> : "Nothing here right now."}</p>}
      </div>
      {!account.isOwner && <p className="muted small">You pay £{(account.pricePence / 100).toFixed(2)} a {account.billingInterval === "year" ? "year" : "month"} for each home shown to guests. Switch one to Hidden if you don&apos;t want to pay for it.</p>}
    </>)}
  </>);
}

function PropDetail({ p, canEdit, onSaved }: { p: Prop; canEdit: boolean; onSaved: () => void }) {
  return (
    <div className="row" style={{ alignItems: "flex-start", gap: 18 }}>
      <div className="field" style={{ flex: "0 0 180px", alignItems: "center" }}>
        <img src={`/api/qr/${p.slug}`} alt={`QR code for ${p.name}`} width={180} height={180} style={{ borderRadius: 8, background: "#fff" }} />
        {p.code && <div className="stay-code-mini" title="Guests can type this at /report instead of scanning">Stay code <b>{p.code}</b></div>}
        <a className="btn small" href={`/api/qr/${p.slug}?download`}>Download QR</a>
        <a className="btn small" href={`/sign/${p.slug}`} target="_blank" rel="noreferrer">Printable sign</a>
        <a className="small" href={`/p/${p.slug}`} target="_blank" rel="noreferrer">Open guest page</a>
      </div>
      <div className="grow" style={{ flex: "1 1 280px" }}>
        {canEdit ? <PropForm p={p} onDone={onSaved} /> : <p style={{ whiteSpace: "pre-wrap" }}>{p.notes || "No notes."}</p>}
      </div>
    </div>
  );
}

function PropForm({ p, onDone, onCancel }: { p?: Prop; onDone: () => void; onCancel?: () => void }) {
  const [f, setF] = useState({ name: p?.name ?? "", city: p?.city ?? "", address: p?.address ?? "", notes: p?.notes ?? "", active: p?.active ?? true });
  const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const id = p?.id ?? "new";
  return (
    <form className={p ? "field" : "panel"} style={{ gap: 12 }} onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setMsg("");
      try { await api(p ? `/api/staff/properties/${p.id}` : "/api/staff/properties", { method: p ? "PATCH" : "POST", body: f }); setMsg("Saved."); onDone(); }
      catch (x) { setMsg((x as Error).message); } finally { setBusy(false); }
    }}>
      {!p && <h3>Add a property</h3>}
      <div className="row">
        <div className="field grow"><label htmlFor={`n-${id}`}>Name guests will recognise</label><input id={`n-${id}`} type="text" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="field" style={{ flex: "0 1 180px" }}><label htmlFor={`c-${id}`}>City</label><input id={`c-${id}`} type="text" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></div>
      </div>
      <div className="field"><label htmlFor={`a-${id}`}>Address</label><input id={`a-${id}`} type="text" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></div>
      <div className="field"><label htmlFor={`t-${id}`}>Notes for the assistant</label>
        <textarea id={`t-${id}`} style={{ minHeight: 150 }} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })}
          placeholder={"Fuse box: hallway cupboard, left of the front door.\nStopcock: under the kitchen sink.\nWi-Fi router: living room TV unit. Network TrustiHost-12, password on the router.\nBoiler: Worcester Greenstar 30i in the utility room. Hot water takes 60 seconds to come through.\nTV: Samsung, use the Source button to switch to HDMI 1 for Netflix."} />
        <span className="muted small">The assistant reads these to guide guests. It won&apos;t reveal door, lockbox or alarm codes, but it&apos;s safest not to put them here.</span></div>
      {p && <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Show this property to guests</label>}
      {msg && <p className="small muted">{msg}</p>}
      <div className="row">
        <button className="btn primary" disabled={busy || !f.name.trim()}>{p ? "Save changes" : "Add property"}</button>
        {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

function DeleteProperty({ p, onDone, onCancel }: { p: Prop; onDone: (msg: string) => void; onCancel: () => void }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const run = async (what: "delete" | "hide") => {
    setBusy(what); setErr("");
    try {
      if (what === "delete") await api(`/api/staff/properties/${p.id}`, { method: "DELETE" });
      else await api(`/api/staff/properties/${p.id}`, { method: "PATCH", body: { active: false } });
      onDone(what === "delete" ? `Deleted ${p.name}.` : `${p.name} is hidden from guests. You can show it again any time.`);
    } catch (e) { setErr((e as Error).message); setBusy(""); }
  };
  return (
    <div className="callout bad field" style={{ gap: 10 }}>
      <p><b>Delete {p.name}?</b> This permanently removes the property{p.recent_issues || p.open_issues ? " and all its reports, chats and photos" : ""}, and its QR code stops working. This can&apos;t be undone.</p>
      {p.hostaway_id && <p className="small">It came from Hostaway, so it will come back the next time you sync. To keep it away, hide it instead.</p>}
      {p.active && <p className="small">Not sure? <b>Hide it</b> instead: guests can&apos;t find it, you stop paying for it, and you can bring it back later.</p>}
      {err && <p className="small">{err}</p>}
      <div className="row">
        <button type="button" className="btn small pl-danger" disabled={!!busy} onClick={() => run("delete")}>{busy === "delete" ? "Deleting…" : "Yes, delete it"}</button>
        {p.active && <button type="button" className="btn small" disabled={!!busy} onClick={() => run("hide")}>{busy === "hide" ? "Hiding…" : "Hide it instead"}</button>}
        <button type="button" className="btn small" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

/** One-tap switch for whether guests can find a property (and whether it's billed). */
function ShowToggle({ p, onChange }: { p: Prop; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <label className="pl-toggle" title={p.active ? "Guests can find this property" : "Hidden from guests"}>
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

/** Actions for the properties ticked in the list. */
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
    if (n) onDone(what === "delete" ? `Deleted ${n} propert${n === 1 ? "y" : "ies"}.` : what === "hide" ? `Hid ${n} propert${n === 1 ? "y" : "ies"} from guests.` : `${n} propert${n === 1 ? "y is" : "ies are"} shown to guests again.`);
  };
  return (
    <div className="pl-bulk" role="region" aria-label="Selected properties">
      <b>{ids.length} selected</b>
      {!confirm ? <div className="row" style={{ gap: 6 }}>
        <button className="btn small" disabled={!!busy} onClick={() => run("show")}>Show to guests</button>
        <button className="btn small" disabled={!!busy} onClick={() => run("hide")}>Hide from guests</button>
        <button className="btn small pl-danger" disabled={!!busy} onClick={() => setConfirm(true)}>Delete…</button>
        <button className="btn small" onClick={onClear}>Clear</button>
      </div> : <div className="field" style={{ gap: 8 }}>
        <p className="small"><b>Delete {ids.length} propert{ids.length === 1 ? "y" : "ies"}?</b> {names.slice(0, 5).join(", ")}{names.length > 5 ? ` and ${names.length - 5} more` : ""}. Their reports, chats and photos are removed too, and their QR codes stop working. This can&apos;t be undone.</p>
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
