"use client";
import { Fragment, useCallback, useEffect, useState } from "react";
import StaffGate, { type Me } from "@/components/StaffGate";
import { api } from "@/components/client";

type Tech = { id: string; name: string; email: string; phone: string; is_admin: boolean; receive_alerts: boolean; active: boolean; open_jobs: number; is_cleaner: boolean; cleaning_only: boolean; maintenance_only: boolean; own_jobs_only: boolean };

export default function TeamPage() {
  return <StaffGate>{(me, _s, account) => <main className="wrap"><div className="wide"><Team me={me} calls={!account.textAlertsOnly} /></div></main>}</StaffGate>;
}

function Team({ me, calls }: { me: Me; calls: boolean }) {
  const [team, setTeam] = useState<Tech[] | null>(null);
  const [err, setErr] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const load = useCallback(() => api<{ team: Tech[] }>("/api/staff/team").then((d) => setTeam(d.team)).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);

  async function patch(id: string, body: Record<string, unknown>) {
    setErr("");
    try { await api(`/api/staff/team/${id}`, { method: "PATCH", body }); load(); } catch (e) { setErr((e as Error).message); }
  }

  return (<>
    <div className="row">
      <div className="field grow" style={{ gap: 4 }}><span className="label">Team</span><h1>Team</h1></div>
      {me.is_admin && <button className="btn primary" onClick={() => setAdding(true)}>Add team member</button>}
    </div>
    <p className="muted">{calls
      ? <>Everyone with &quot;Alerts&quot; on gets a text message and a phone call for every new guest report, and a text when the assistant hands a job over. People also get a text and call when a job is assigned to them.</>
      : <>Everyone with &quot;Alerts&quot; on gets a text message for every new guest report and when the assistant hands a job over. People also get a text when a job is assigned to them.</>}</p>
    {err && <p className="callout">{err}</p>}
    {adding && <AddForm onDone={() => { setAdding(false); load(); }} onCancel={() => setAdding(false)} />}
    {team === null ? <p className="muted">Loading…</p> : (
      <div className="panel scroll-x" style={{ padding: 0 }}>
        <table className="table">
          <thead><tr><th>Name</th><th>Mobile</th><th>Open jobs</th><th>Alerts</th><th>Role</th><th /></tr></thead>
          <tbody>
            {team.map((t) => (<Fragment key={t.id}>
              <tr style={{ opacity: t.active ? 1 : 0.55 }}>
                <td><b>{t.name}</b>{t.id === me.id ? " (you)" : ""}<div className="muted small">{t.email}</div></td>
                <td className="mono">{t.phone || <span className="muted">none</span>}</td>
                <td>{t.open_jobs}</td>
                <td><label className="check"><input type="checkbox" checked={t.receive_alerts} disabled={!me.is_admin && t.id !== me.id} onChange={(e) => patch(t.id, { receiveAlerts: e.target.checked })} /> {t.receive_alerts ? "On" : "Off"}</label></td>
                <td>{t.cleaning_only ? "Cleaning Portal only" : t.maintenance_only ? (t.own_jobs_only ? "Maintenance only · their jobs" : "Maintenance Portal only") : t.is_admin ? "Admin" : t.is_cleaner ? "Cleaner" : "Technician"}{t.is_admin && t.is_cleaner ? " · cleans" : ""}{t.active ? "" : " · inactive"}</td>
                <td>{(me.is_admin || t.id === me.id) && <button className="btn small" onClick={() => setEditing(editing === t.id ? null : t.id)}>{editing === t.id ? "Close" : "Edit"}</button>}</td>
              </tr>
              {editing === t.id && <tr><td colSpan={6}><EditForm t={t} me={me} onSave={async (b) => { await patch(t.id, b); setEditing(null); }} /></td></tr>}
            </Fragment>))}
          </tbody>
        </table>
      </div>
    )}
  </>);
}

function AddForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState({ name: "", email: "", phone: "", password: "", isAdmin: false, isCleaner: false, cleaningOnly: false, maintenanceOnly: false, ownJobsOnly: false });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <form className="panel" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try { await api("/api/staff/team", { body: f }); onDone(); } catch (x) { setErr((x as Error).message); setBusy(false); }
    }}>
      <h3>Add a team member</h3>
      <div className="row">
        <div className="field grow"><label htmlFor="tn">Name</label><input id="tn" type="text" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="field grow"><label htmlFor="te">Email (their sign-in)</label><input id="te" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
      </div>
      <div className="row">
        <div className="field grow"><label htmlFor="tp">Mobile for alerts</label><input id="tp" type="tel" placeholder="+447700900123" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
        <div className="field grow"><label htmlFor="tw">Starting password (10+ characters)</label><input id="tw" type="text" autoComplete="off" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></div>
      </div>
      {!f.maintenanceOnly && <label className="check"><input type="checkbox" checked={f.isCleaner} onChange={(e) => setF({ ...f, isCleaner: e.target.checked })} /> Cleaner (does turnover cleans; sees their cleans in the Cleaning Portal)</label>}
      {!f.maintenanceOnly && <label className="check"><input type="checkbox" checked={f.cleaningOnly} onChange={(e) => setF({ ...f, cleaningOnly: e.target.checked, isAdmin: false })} /> Cleaning Portal only (a cleaning company or cleaner: sees only the cleans you assign them)</label>}
      {!f.cleaningOnly && <label className="check"><input type="checkbox" checked={f.maintenanceOnly} onChange={(e) => setF({ ...f, maintenanceOnly: e.target.checked, isAdmin: false, isCleaner: false })} /> Maintenance Portal only (a handyman or maintenance company: sees maintenance jobs and messages guests, nothing else)</label>}
      {f.maintenanceOnly && <label className="check" style={{ marginLeft: 26 }}><input type="checkbox" checked={f.ownJobsOnly} onChange={(e) => setF({ ...f, ownJobsOnly: e.target.checked })} /> Only the jobs you give them (otherwise they see every open job and can take one)</label>}
      {!f.cleaningOnly && !f.maintenanceOnly && <label className="check"><input type="checkbox" checked={f.isAdmin} onChange={(e) => setF({ ...f, isAdmin: e.target.checked })} /> Admin (can manage properties and the team)</label>}
      <p className="muted small">Give them the starting password yourself. They can change it after signing in. A cleaner or maintenance company that already works for another TrustiHost host keeps their usual sign-in, so you can leave the password empty.</p>
      {err && <p className="callout">{err}</p>}
      <div className="row"><button className="btn primary" disabled={busy}>Add</button><button type="button" className="btn" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

function EditForm({ t, me, onSave }: { t: Tech; me: Me; onSave: (b: Record<string, unknown>) => Promise<void> }) {
  const [name, setName] = useState(t.name); const [phone, setPhone] = useState(t.phone); const [pw, setPw] = useState("");
  const [isAdmin, setIsAdmin] = useState(t.is_admin); const [active, setActive] = useState(t.active); const [isCleaner, setIsCleaner] = useState(t.is_cleaner); const [cleaningOnly, setCleaningOnly] = useState(t.cleaning_only);
  const [maintenanceOnly, setMaintenanceOnly] = useState(t.maintenance_only); const [ownJobsOnly, setOwnJobsOnly] = useState(t.own_jobs_only);
  return (
    <div className="field" style={{ gap: 10, padding: "6px 0" }}>
      <div className="row">
        <div className="field grow"><label htmlFor={`en-${t.id}`}>Name</label><input id={`en-${t.id}`} type="text" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field grow"><label htmlFor={`ep-${t.id}`}>Mobile</label><input id={`ep-${t.id}`} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
        <div className="field grow"><label htmlFor={`ew-${t.id}`}>New password</label><input id={`ew-${t.id}`} type="password" autoComplete="new-password" placeholder="Leave blank to keep" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
      </div>
      {me.is_admin && t.id !== me.id && <div className="row">
        {!maintenanceOnly && <label className="check"><input type="checkbox" checked={isCleaner} onChange={(e) => setIsCleaner(e.target.checked)} /> Cleaner</label>}
        {!maintenanceOnly && <label className="check"><input type="checkbox" checked={cleaningOnly} onChange={(e) => { setCleaningOnly(e.target.checked); if (e.target.checked) setIsAdmin(false); }} /> Cleaning Portal only</label>}
        {!cleaningOnly && <label className="check"><input type="checkbox" checked={maintenanceOnly} onChange={(e) => { setMaintenanceOnly(e.target.checked); if (e.target.checked) { setIsAdmin(false); setIsCleaner(false); } }} /> Maintenance Portal only</label>}
        {maintenanceOnly && <label className="check"><input type="checkbox" checked={ownJobsOnly} onChange={(e) => setOwnJobsOnly(e.target.checked)} /> Only jobs given to them</label>}
        {!cleaningOnly && !maintenanceOnly && <label className="check"><input type="checkbox" checked={isAdmin} onChange={(e) => setIsAdmin(e.target.checked)} /> Admin</label>}
        <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active (can sign in)</label>
      </div>}
      <div><button className="btn primary small" onClick={() => onSave({ name, phone, ...(pw ? { password: pw } : {}), ...(me.is_admin && t.id !== me.id ? { isAdmin, active, cleaningOnly, maintenanceOnly, ownJobsOnly } : {}), ...(me.is_admin ? { isCleaner } : {}) })}>Save</button></div>
    </div>
  );
}
