"use client";
import { useEffect, useState } from "react";
import StaffGate from "./StaffGate";
import { api } from "./client";
import { PORTALS, type PortalKey } from "@/lib/portals";

/** Page for a TrustiHost portal that isn't built yet: what it will do, and a way to register interest. */
export default function ComingSoon({ portal }: { portal: PortalKey }) {
  const p = PORTALS.find((x) => x.key === portal)!;
  return <StaffGate>{(me) => <main className="wrap"><div className="col"><Body p={p} isOwner={me.is_owner} /></div></main>}</StaffGate>;
}

function Body({ p, isOwner }: { p: (typeof PORTALS)[number]; isOwner: boolean }) {
  const [interested, setInterested] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { api<{ portals: string[] }>("/api/staff/interest").then((d) => setInterested(d.portals.includes(p.key))).catch(() => setInterested(false)); }, [p.key]);
  const toggle = async () => {
    setBusy(true); setErr("");
    try { await api("/api/staff/interest", { body: { portal: p.key, interested: !interested } }); setInterested(!interested); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (<>
    <section className="hero-band">
      <span className="label">Coming soon</span>
      <h1>{p.name}</h1>
      <p>{p.blurb}</p>
    </section>
    <section className="panel">
      <h3>What it will do</h3>
      <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
      <p className="muted small">It will use the same properties, team and sign-in as your Maintenance Portal, so there&apos;s nothing extra to set up.</p>
    </section>
    {!isOwner && (
      <section className="panel">
        <h3>Want it?</h3>
        <p className="muted">Tell us you&apos;re interested and we&apos;ll let you know as soon as it&apos;s ready. It helps us decide what to build first.</p>
        {err && <p className="callout">{err}</p>}
        {interested === null ? <p className="muted small">Loading…</p> : interested
          ? <div className="row"><span className="pill s-fixed">You&apos;re on the list</span><button className="btn small" disabled={busy} onClick={toggle}>Remove me</button></div>
          : <button className="btn primary" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={toggle}>I&apos;m interested</button>}
      </section>
    )}
    {isOwner && <p className="muted small">Hosts who tap &quot;I&apos;m interested&quot; here are counted on your Hosts dashboard.</p>}
    <a className="btn" style={{ alignSelf: "flex-start" }} href="/staff">← Back to the Maintenance Portal</a>
  </>);
}
