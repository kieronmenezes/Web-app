"use client";
import { useCallback, useEffect, useState } from "react";
import type { Me } from "@/components/StaffGate";
import { api } from "@/components/client";
import { makePassword } from "./ui";

type Person = { id: string; name: string; email: string; phone: string; active: boolean; is_admin: boolean; is_cleaner: boolean; cleaning_only: boolean };

/** The host's cleaners: cleaning companies and people with a Cleaning-Portal-only login, plus team members who also clean. */
export default function CleaningTeam({ me, onClose }: { me: Me; onClose: () => void }) {
  const [team, setTeam] = useState<Person[] | null>(null);
  const [err, setErr] = useState("");
  const [adding, setAdding] = useState(false);
  const [made, setMade] = useState<{ name: string; email: string; password: string } | null>(null);
  const [reset, setReset] = useState<{ name: string; email: string; password: string } | null>(null);
  const load = useCallback(() => api<{ team: Person[] }>("/api/staff/team").then((d) => setTeam(d.team)).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const cleaners = (team ?? []).filter((t) => t.cleaning_only || t.is_cleaner);

  async function patch(p: Person, body: Record<string, unknown>) {
    setErr("");
    try { await api(`/api/staff/team/${p.id}`, { method: "PATCH", body }); load(); } catch (e) { setErr((e as Error).message); }
  }
  async function newPassword(p: Person) {
    const password = makePassword();
    await patch(p, { password });
    setReset({ name: p.name, email: p.email, password });
  }

  return (
    <section className="ios-card cl-sheet" aria-label="Cleaning team">
      <div className="row" style={{ alignItems: "center" }}>
        <h3 className="grow">Cleaning team</h3>
        <button className="ios-btn ghost" onClick={onClose}>Done</button>
      </div>
      <p className="muted small">Cleaning companies and cleaners sign in with their own login and only see the Cleaning Portal: just the cleans you assign them. No guest messages, bookings, settings or billing.</p>
      {err && <p className="callout">{err}</p>}
      {made && <Credentials title={`${made.name} can sign in now`} {...made} onDone={() => setMade(null)} />}
      {reset && <Credentials title={`New password for ${reset.name}`} {...reset} onDone={() => setReset(null)} />}
      {team === null ? <p className="muted small">Loading…</p> : (
        <div className="ios-group">
          {cleaners.length === 0 && <div className="ios-cell muted small">No cleaners yet. Add your cleaning company below.</div>}
          {cleaners.map((p) => (
            <div key={p.id} className="ios-cell cl-person" style={{ opacity: p.active ? 1 : 0.55 }}>
              <span className="cl-avatar" aria-hidden="true">{p.name.replace(/[^A-Za-z ]/g, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "C"}</span>
              <span className="grow"><b>{p.name}</b><span className="muted small">{p.email} · {p.cleaning_only ? "Cleaning Portal only" : p.is_admin ? "Admin who also cleans" : "Team member who also cleans"}{p.active ? "" : " · switched off"}</span></span>
              {me.is_admin && p.id !== me.id && <>
                <button className="ios-act" onClick={() => newPassword(p)}>New password</button>
                <button className="ios-act" onClick={() => patch(p, { active: !p.active })}>{p.active ? "Switch off" : "Switch on"}</button>
              </>}
            </div>
          ))}
        </div>
      )}
      {adding ? <AddCleaner onMade={(c) => { setAdding(false); setMade(c); load(); }} onCancel={() => setAdding(false)} />
        : <button className="ios-btn" style={{ alignSelf: "flex-start" }} onClick={() => setAdding(true)}>+ Add a cleaning company or cleaner</button>}
    </section>
  );
}

function AddCleaner({ onMade, onCancel }: { onMade: (c: { name: string; email: string; password: string }) => void; onCancel: () => void }) {
  const [f, setF] = useState({ name: "", email: "", phone: "", password: "" });
  useEffect(() => { setF((x) => ({ ...x, password: makePassword() })); }, []);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <form className="field cl-add" style={{ gap: 12 }} onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try { await api("/api/staff/team", { body: { ...f, cleaningOnly: true } }); onMade({ name: f.name, email: f.email.trim().toLowerCase(), password: f.password }); }
      catch (x) { setErr((x as Error).message); setBusy(false); }
    }}>
      <div className="row">
        <div className="field grow"><label htmlFor="cc-n">Company or cleaner name</label><input id="cc-n" type="text" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Shine & Gloss" /></div>
        <div className="field grow"><label htmlFor="cc-e">Email (their sign-in)</label><input id="cc-e" type="email" autoComplete="off" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="bookings@company.co.uk" /></div>
      </div>
      <div className="row">
        <div className="field grow"><label htmlFor="cc-p">Mobile <span className="muted">(optional)</span></label><input id="cc-p" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="+447700900123" /></div>
        <div className="field grow"><label htmlFor="cc-w">Password</label>
          <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
            <input id="cc-w" type="text" className="mono" autoComplete="off" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} style={{ flex: 1, minWidth: 0 }} />
            <button type="button" className="ios-act" onClick={() => setF({ ...f, password: makePassword() })}>New</button>
          </div>
        </div>
      </div>
      <p className="muted small">They&apos;ll only have access to the Cleaning Portal. You can switch them off or reset the password at any time.</p>
      {err && <p className="callout">{err}</p>}
      <div className="row"><button className="ios-btn" disabled={busy || !f.name.trim() || !f.email.trim() || f.password.length < 10}>{busy ? "Creating…" : "Create login"}</button><button type="button" className="ios-btn ghost" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

function Credentials({ title, name, email, password, onDone }: { title: string; name: string; email: string; password: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const url = typeof window !== "undefined" ? `${window.location.origin}/cleaning` : "/cleaning";
  const text = `Hi ${name}, here's your TrustiHost Cleaning Portal login.\nSign in: ${url}\nEmail: ${email}\nPassword: ${password}\nYou'll see the cleans assigned to you, with each property's checklist.`;
  return (
    <div className="cl-creds" role="status">
      <b>✓ {title}</b>
      <dl><dt>Sign in at</dt><dd className="mono">{url}</dd><dt>Email</dt><dd className="mono">{email}</dd><dt>Password</dt><dd className="mono">{password}</dd></dl>
      <p className="small">Copy these now: the password won&apos;t be shown again.</p>
      <div className="row">
        <button className="ios-btn" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); } }}>{copied ? "Copied ✓" : "Copy sign-in details"}</button>
        <button className="ios-btn ghost" onClick={onDone}>Done</button>
      </div>
    </div>
  );
}
