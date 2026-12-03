"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import StaffGate, { type Me } from "@/components/StaffGate";
import { api } from "@/components/client";

export default function CleaningAccount() {
  return <StaffGate>{(me, _s, _a, refresh) => <main className="wrap"><div className="col ios cl"><Account me={me} refresh={refresh} /></div></main>}</StaffGate>;
}

function Account({ me, refresh }: { me: Me; refresh: () => void }) {
  const [name, setName] = useState(me.name);
  const [phone, setPhone] = useState(me.phone);
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function save(body: Record<string, unknown>, ok: string) {
    setBusy(true); setErr(""); setMsg("");
    // Cleaning logins change their details at every host they work for, so it stays one login.
    try { await api(me.cleaning_only ? "/api/cleaning/hosts" : `/api/staff/team/${me.id}`, { method: "PATCH", body }); setMsg(ok); setPw(""); setPw2(""); refresh(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (<>
    <Link className="cl-back" href="/cleaning">‹ My cleans</Link>
    <div className="field" style={{ gap: 4 }}><span className="label">{me.links?.length ? "TrustiHost Cleaning" : me.account_name}</span><h1>My account</h1></div>
    {me.cleaning_only && <Hosts me={me} />}
    <form className="ios-card" onSubmit={(e) => { e.preventDefault(); save({ name, phone }, "Saved."); }}>
      <h3>Details</h3>
      <div className="field"><label htmlFor="ac-n">Name</label><input id="ac-n" type="text" value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="field"><label htmlFor="ac-e">Email (your sign-in)</label><input id="ac-e" type="text" value={me.email} disabled /></div>
      <div className="field"><label htmlFor="ac-p">Mobile</label><input id="ac-p" type="tel" value={phone} placeholder="+447700900123" onChange={(e) => setPhone(e.target.value)} /></div>
      <button className="ios-btn" style={{ alignSelf: "flex-start" }} disabled={busy}>Save</button>
    </form>
    <form className="ios-card" onSubmit={(e) => { e.preventDefault(); if (pw !== pw2) { setErr("The two passwords don't match."); return; } save({ password: pw }, "Password changed."); }}>
      <h3>Change password</h3>
      {(me.links?.length ?? 0) > 1 && <p className="muted small">This changes it for all your hosts. It&apos;s one login.</p>}
      <div className="field"><label htmlFor="ac-w">New password (10+ characters)</label><input id="ac-w" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
      <div className="field"><label htmlFor="ac-w2">Type it again</label><input id="ac-w2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
      <button className="ios-btn" style={{ alignSelf: "flex-start" }} disabled={busy || pw.length < 10}>Change password</button>
    </form>
    {err && <p className="callout">{err}</p>}
    {msg && <p className="callout ok" role="status">{msg}</p>}
  </>);
}

/** Every host this cleaner works for. One sign-in covers them all. */
function Hosts({ me }: { me: Me }) {
  const [hosts, setHosts] = useState<{ as: string; host: string; current: boolean }[] | null>(null);
  const [err, setErr] = useState("");
  const [leaving, setLeaving] = useState<string | null>(null);
  const load = () => api<{ hosts: { as: string; host: string; current: boolean }[] }>("/api/cleaning/hosts").then((r) => setHosts(r.hosts)).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (!hosts) return null;
  return (
    <section className="ios-card">
      <h3>Hosts you clean for</h3>
      <p className="muted small">{hosts.length > 1 ? "You see all of their cleans and messages in one place, with one sign-in." : "When another TrustiHost host adds you with this email or mobile number, their cleans appear here too. You keep the same sign-in."}</p>
      <div className="ios-group">
        {hosts.map((h) => (
          <div key={h.as} className="ios-cell cl-person cl-hostrow">
            <span className="cl-avatar" aria-hidden="true">{h.host.replace(/[^A-Za-z ]/g, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "H"}</span>
            <span className="grow"><b>{h.host}</b></span>
            {hosts.length > 1 && (leaving === h.as
              ? <div className="cl-person-acts"><span className="small grow">Stop cleaning for {h.host}? You won&apos;t see their cleans any more. They can add you again.</span>
                  <button className="ios-act" onClick={async () => { try { await api(`/api/cleaning/hosts?as=${h.as}`, { method: "DELETE" }); window.location.reload(); } catch (e) { setErr((e as Error).message); } }}>Leave</button>
                  <button className="ios-act" onClick={() => setLeaving(null)}>Cancel</button></div>
              : <button className="ios-act" onClick={() => setLeaving(h.as)}>Leave</button>)}
          </div>
        ))}
      </div>
      {err && <p className="callout">{err}</p>}
    </section>
  );
}
