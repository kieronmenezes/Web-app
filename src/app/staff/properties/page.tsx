"use client";
import { useCallback, useEffect, useState } from "react";
import MaintenanceTabs from "@/components/MaintenanceTabs";
import StaffGate, { type Account, type Me, type Services } from "@/components/StaffGate";
import { api } from "@/components/client";

type Prop = { id: string; name: string; slug: string; city: string; address: string; notes: string; hostaway_id: string | null; active: boolean; recent_issues: number; open_issues: number };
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
        <button className="btn primary" onClick={() => setAdding(true)}>Add property</button>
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
    {adding && <PropForm onDone={() => { setAdding(false); load(); }} onCancel={() => setAdding(false)} />}
    {list === null ? <p className="muted">Loading…</p> : list.length === 0 ? (
      <div className="empty">No properties yet. {me.is_admin ? "Sync from Hostaway or add one by hand. Each property gets its own QR code for guests." : "Ask an admin to add them."}</div>
    ) : (
      <div className="list">
        {list.map((p) => (
          <div key={p.id} className="panel" style={{ opacity: p.active ? 1 : 0.6 }}>
            <div className="row">
              <div className="grow">
                <h3>{p.name}</h3>
                <p className="muted small">{[p.city, p.address].filter(Boolean).join(" · ") || "No address"}{p.hostaway_id ? " · from Hostaway" : ""}{p.active ? "" : " · hidden from guests"}</p>
              </div>
              <span className="muted small">{p.open_issues} open · {p.recent_issues} in 90 days</span>
              <button className="btn small" onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? "Close" : "QR code & notes"}</button>
            </div>
            {!p.notes.trim() && <p className="small muted">No notes for the assistant yet. Add where the fuse box, stopcock and router are so it can guide guests better.</p>}
            {open === p.id && <PropDetail p={p} canEdit={me.is_admin} onSaved={load} />}
          </div>
        ))}
      </div>
    )}
  </>);
}

function PropDetail({ p, canEdit, onSaved }: { p: Prop; canEdit: boolean; onSaved: () => void }) {
  return (
    <div className="row" style={{ alignItems: "flex-start", gap: 18 }}>
      <div className="field" style={{ flex: "0 0 180px", alignItems: "center" }}>
        <img src={`/api/qr/${p.slug}`} alt={`QR code for ${p.name}`} width={180} height={180} style={{ borderRadius: 8, background: "#fff" }} />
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
      {p && <DeleteProperty p={p} onDone={onDone} />}
      {msg && <p className="small muted">{msg}</p>}
      <div className="row">
        <button className="btn primary" disabled={busy || !f.name.trim()}>{p ? "Save changes" : "Add property"}</button>
        {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

function DeleteProperty({ p, onDone }: { p: Prop; onDone: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!confirm) return <button type="button" className="btn small" style={{ alignSelf: "flex-start", color: "var(--red)" }} onClick={() => setConfirm(true)}>Delete property…</button>;
  return (
    <div className="callout bad field" style={{ gap: 10 }}>
      <p><b>Delete {p.name}?</b> This permanently removes the property{p.recent_issues || p.open_issues ? " and all its reports, chats and photos" : ""}, and its QR code will stop working. This can&apos;t be undone.</p>
      {p.hostaway_id && <p className="small">It came from Hostaway, so it will come back the next time you sync. To keep it away, hide it from guests instead (untick the box above and save).</p>}
      {err && <p className="small">{err}</p>}
      <div className="row">
        <button type="button" className="btn small" style={{ background: "var(--red)", borderColor: "var(--red)", color: "#fff" }} disabled={busy} onClick={async () => {
          setBusy(true); setErr("");
          try { await api(`/api/staff/properties/${p.id}`, { method: "DELETE" }); onDone(); }
          catch (e) { setErr((e as Error).message); setBusy(false); }
        }}>{busy ? "Deleting…" : "Yes, delete it"}</button>
        <button type="button" className="btn small" onClick={() => setConfirm(false)}>Cancel</button>
      </div>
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
