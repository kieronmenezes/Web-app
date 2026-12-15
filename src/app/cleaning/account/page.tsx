"use client";
import Link from "next/link";
import { useState } from "react";
import StaffGate, { type Me } from "@/components/StaffGate";
import { api } from "@/components/client";
import HostsCard from "@/components/HostsCard";
import DeleteAccount from "@/components/DeleteAccount";

export default function CleaningAccount() {
  return <StaffGate>{(me, _s, _a, refresh) => <main className="wrap"><div className="col ios cl"><Account me={me} refresh={refresh} /><DeleteAccount /></div></main>}</StaffGate>;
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
    {me.cleaning_only && <HostsCard kind="cleaning" />}
    <form className="ios-card" onSubmit={(e) => { e.preventDefault(); save({ name, phone }, "Saved."); }}>
      <h3>Details</h3>
      <div className="field"><label htmlFor="ac-n">Name</label><input id="ac-n" type="text" value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="field"><label htmlFor="ac-e">Email (your sign-in)</label><input id="ac-e" type="text" value={me.email} disabled /></div>
      <div className="field"><label htmlFor="ac-p">Mobile</label><input id="ac-p" type="tel" value={phone} placeholder="07700 900123" onChange={(e) => setPhone(e.target.value)} /></div>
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
