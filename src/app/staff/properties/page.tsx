"use client";
import { useCallback, useEffect, useState } from "react";
import MaintenanceTabs from "@/components/MaintenanceTabs";
import StaffGate, { type Account, type Me, type Services } from "@/components/StaffGate";
import { api } from "@/components/client";

type Prop = { id: string; name: string; slug: string; city: string; address: string; notes: string; hostaway_id: string | null; active: boolean; recent_issues: number; open_issues: number; code?: string | null };
type Repeat = { property: string; category: string; n: number };

export default function PropertiesPage() {
  return <StaffGate>{(me, services, account, refresh) => <main className="wrap"><div className="wide"><MaintenanceTabs /><Properties me={me} services={services} account={account} refresh={refresh} /></div></main>}</StaffGate>;
}

function Properties({ me, services, account, refresh }: { me: Me; services: Services; account: Account; refresh: () => void }) {
  const [list, setList] = useState<Prop[] | null>(null);
  const [repeats, setRepeats] = useState<Repeat[]>([]);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [syncMsg, setSyncMsg] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState("");
  const [q, setQ] = useState("");
  const [del, setDel] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 5000); return () => clearTimeout(t); }, [toast]);
  const shown = (list ?? []).filter((p) => !q.trim() || `${p.name} ${p.city} ${p.address}`.toLowerCase().includes(q.trim().toLowerCase()));

  const load = useCallback(() => api<{ properties: Prop[]; repeats: Repeat[] }>("/api/staff/properties")
    .then((d) => { setList(d.properties); setRepeats(d.repeats); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);

  async function sync() {
    setSyncing(true); setSyncMsg("");
    try { const r = await api<{ total: number; added: number; updated: number }>("/api/staff/properties/sync", { method: "POST" }); setSyncMsg(`Synced ${r.total} Hostaway listings: ${r.added} added, ${r.updated} updated.`); load(); }
    catch (e) { setSyncMsg((e as Error).message); }
    finally { setSyncing(false); }
  }

  return (<>
    <div className="row">
      <div className="field grow" style={{ gap: 4 }}><span className="label">Properties</span><h1>Your properties</h1></div>
      {me.is_admin && <>
        <button className="btn" disabled={syncing || !services.hostaway} onClick={sync} title={services.hostaway ? "" : "Add HOSTAWAY_ACCOUNT_ID and HOSTAWAY_API_KEY to connect"}>{syncing ? "Syncing…" : "Sync from Hostaway"}</button>
      </>}
    </div>
    {me.is_admin && !account.isOwner && <HostawayConnect account={account} onChange={refresh} />}
    {!account.isOwner && <p className="muted small">You pay £{(account.pricePence / 100).toFixed(2)} a {account.billingInterval === "year" ? "year" : "month"} for each listing shown to guests on your package. Untick &quot;Show this property to guests&quot; on any you don&apos;t want to pay for.</p>}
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
    {me.is_admin && <QuickAdd account={account} onAdded={(names) => { setToast(names.length === 1 ? `Added ${names[0]}. Its QR code is ready.` : `Added ${names.length} properties. Their QR codes are ready.`); load(); }} bulk={adding} setBulk={setAdding} />}
    {toast && <p className="callout ok" role="status">{toast}</p>}
    {list === null ? <p className="muted">Loading…</p> : list.length === 0 ? (
      <div className="empty">No properties yet. {me.is_admin ? "Type a name above and press Add, or sync from Hostaway. Each property gets its own QR code for guests." : "Ask an admin to add them."}</div>
    ) : (<>
      <div className="pl-tools">
        {list.length > 5 && <input type="search" placeholder={`Search ${list.length} properties`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search properties" />}
        {me.is_admin && <label className="check small"><input type="checkbox" checked={shown.length > 0 && shown.every((p) => picked.has(p.id))} onChange={(e) => setPicked(e.target.checked ? new Set(shown.map((p) => p.id)) : new Set())} /> Select all</label>}
        <span className="muted small">{list.filter((p) => p.active).length} shown to guests · {list.filter((p) => !p.active).length} hidden</span>
      </div>
      {me.is_admin && picked.size > 0 && <BulkBar ids={[...picked]} list={list} onDone={(msg) => { setPicked(new Set()); setToast(msg); load(); }} onClear={() => setPicked(new Set())} />}
      <div className="list">
        {shown.map((p) => (
          <div key={p.id} className={`panel pl-row${p.active ? "" : " off"}${picked.has(p.id) ? " picked" : ""}`}>
            <div className="pl-main">
              {me.is_admin && <input type="checkbox" className="pl-pick" aria-label={`Select ${p.name}`} checked={picked.has(p.id)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(p.id); else n.delete(p.id); setPicked(n); }} />}
              <div className="grow" style={{ minWidth: 0 }}>
                <h3>{p.name}</h3>
                <p className="muted small">{[p.city, p.address].filter(Boolean).join(" · ") || "No address"}{p.hostaway_id ? " · from Hostaway" : ""}</p>
                <p className="muted small">{p.open_issues} open · {p.recent_issues} reports in 90 days{!p.notes.trim() ? " · no notes for the assistant yet" : ""}</p>
              </div>
              {me.is_admin && <ShowToggle p={p} onChange={load} />}
              <div className="pl-actions">
                <button className="btn small" onClick={() => { setOpen(open === p.id ? null : p.id); setDel(null); }}>{open === p.id ? "Close" : me.is_admin ? "Edit & QR code" : "QR code & notes"}</button>
                {me.is_admin && <button className="btn small pl-del" onClick={() => { setDel(del === p.id ? null : p.id); setOpen(null); }} aria-label={`Delete ${p.name}`}>
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></svg> Delete</button>}
              </div>
            </div>
            {del === p.id && <DeleteProperty p={p} onDone={(msg) => { setDel(null); setToast(msg); load(); }} onCancel={() => setDel(null)} />}
            {open === p.id && <PropDetail p={p} canEdit={me.is_admin} onSaved={load} />}
          </div>
        ))}
        {shown.length === 0 && <p className="muted small">No properties match &quot;{q}&quot;.</p>}
      </div>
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
