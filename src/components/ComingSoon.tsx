"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import StaffGate from "./StaffGate";
import Header from "./Header";
import PortalRail from "./PortalRail";
import { api } from "./client";
import { PORTALS, type PortalKey } from "@/lib/portals";
import { PLANS, planIncludes } from "@/lib/plans";

type P = (typeof PORTALS)[number];

/** Page for a TrustiHost portal that isn't built yet. Anyone can read it; signed-in hosts can register interest. */
export default function ComingSoon({ portal }: { portal: PortalKey }) {
  const p = PORTALS.find((x) => x.key === portal)!;
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => { api<{ me: unknown }>("/api/staff/me").then((d) => setSignedIn(!!d.me)).catch(() => setSignedIn(false)); }, []);
  if (signedIn === null) return <><Header /><main className="wrap"><div className="col"><p className="muted">Loading…</p></div></main></>;
  if (signedIn) return <StaffGate>{(me, _s, account) => <main className="wrap"><div className="col"><Body p={p} />
    {!me.is_owner && (planIncludes(account.plan, p.key)
      ? <p className="callout ok">Included in your {PLANS.find((x) => x.key === account.plan)?.name} package. We&apos;ll switch it on for you as soon as it&apos;s released, at no extra cost.</p>
      : PLANS.some((x) => x.portals.includes(p.key) && x.buyable)
        ? <p className="callout">Not in your current package. It&apos;s included in {PLANS.filter((x) => x.portals.includes(p.key) && x.buyable).map((x) => x.name).join(" and ")}; you can switch on the Billing page.</p>
        : <p className="callout ok">We&apos;ll let you know which packages include it as soon as it&apos;s released.</p>)}
    <Interest p={p} isOwner={me.is_owner} /></div></main>}</StaffGate>;
  return (<>
    <Header />
    <div className="with-rail"><main className="wrap"><div className="col">
      <Body p={p} />
      <section className="panel">
        <h3>Want it?</h3>
        <p className="muted">Hosts using TrustiHost can register interest from inside their account, and we&apos;ll let them know as soon as it&apos;s ready.</p>
        <div className="row"><Link className="btn primary" href="/hosts">Try TrustiHost free</Link><Link className="btn" href="/staff">Sign in</Link></div>
      </section>
    </div></main></div>
    <PortalRail />
  </>);
}

function Body({ p }: { p: P }) {
  return (<>
    <section className="hero-band">
      <span className="label">Coming soon</span>
      <h1>{p.name}</h1>
      <p>{p.blurb}</p>
    </section>
    <section className="panel">
      <h3>What it will do</h3>
      <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
      <p className="muted small">It will use the same properties, team and sign-in as the Maintenance Portal, so there&apos;s nothing extra to set up.</p>
    </section>
  </>);
}

function Interest({ p, isOwner }: { p: P; isOwner: boolean }) {
  const [interested, setInterested] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { api<{ portals: string[] }>("/api/staff/interest").then((d) => setInterested(d.portals.includes(p.key))).catch(() => setInterested(false)); }, [p.key]);
  const toggle = async () => {
    setBusy(true); setErr("");
    try { await api("/api/staff/interest", { body: { portal: p.key, interested: !interested } }); setInterested(!interested); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (isOwner) return <p className="muted small">Hosts who tap &quot;I&apos;m interested&quot; here are counted on your Hosts dashboard.</p>;
  return (
    <section className="panel">
      <h3>Want it?</h3>
      <p className="muted">Tell us you&apos;re interested and we&apos;ll let you know as soon as it&apos;s ready. It helps us decide what to build first.</p>
      {err && <p className="callout">{err}</p>}
      {interested === null ? <p className="muted small">Loading…</p> : interested
        ? <div className="row"><span className="pill s-fixed">You&apos;re on the list</span><button className="btn small" disabled={busy} onClick={toggle}>Remove me</button></div>
        : <button className="btn primary" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={toggle}>I&apos;m interested</button>}
    </section>
  );
}
