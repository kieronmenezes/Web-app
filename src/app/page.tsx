"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import Header from "@/components/Header";
import PortalRail from "@/components/PortalRail";
import { PORTALS } from "@/lib/portals";
import { api, savedReports, ago, type SavedReport } from "@/components/client";

type Prop = { name: string; slug: string; city: string };

export default function Home() {
  const [q, setQ] = useState("");
  const [props, setProps] = useState<Prop[] | null>(null);
  const [err, setErr] = useState("");
  const [mine, setMine] = useState<SavedReport[]>([]);

  useEffect(() => { setMine(savedReports()); }, []);
  useEffect(() => {
    if (q.trim().length < 2) { setProps(null); return; }
    const t = setTimeout(() => {
      api<{ properties: Prop[] }>(`/api/properties?q=${encodeURIComponent(q.trim())}`).then((d) => { setProps(d.properties); setErr(""); }).catch((e) => setErr(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <>
      <Header />
      <div className="with-rail">
      <main className="wrap">
        <div className="col">
          <div className="hero-band">
            <span className="label">Guest maintenance</span>
            <h1>Something not working at your stay?</h1>
            <p>Report it here with a photo. Our assistant will try to help you fix it straight away, and if it can&apos;t, the maintenance team takes over in the same chat.</p>
          </div>

          <section className="panel">
            <h3>Where are you staying?</h3>
            <p className="muted small">The quickest way is to scan the QR code in your property. Or search for it here:</p>
            <div className="field"><label htmlFor="find">Property name or street</label>
              <input id="find" type="text" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Camden or Rotherhithe" /></div>
            {err && <p className="callout">{err}</p>}
            {props && props.length === 0 && <p className="muted small">No matching properties. Check the spelling, or scan the QR code in your property.</p>}
            {props && props.length > 0 && <div className="list">{props.map((p) => (
              <Link key={p.slug} className="item" href={`/p/${p.slug}`}><span className="t">{p.name}</span><span className="pill s-troubleshooting">Report</span>{p.city && <span className="m">{p.city}</span>}</Link>
            ))}</div>}
          </section>

          <section className="panel">
            <h3>Your reports</h3>
            {mine.length === 0 ? (
              <div className="empty">No reports on this device yet. Anything you report will appear here so you can follow its progress.</div>
            ) : (
              <div className="list">
                {mine.map((r) => (
                  <Link key={r.id} className="item" href={`/i/${r.id}#t=${r.token}`}>
                    <span className="t">{r.title}</span><span />
                    <span className="m"><span>{r.property}</span><span>{ago(new Date(r.at))}</span></span>
                  </Link>
                ))}
              </div>
            )}
          </section>
          <section className="field" style={{ gap: 12 }} aria-labelledby="portals-h">
            <div className="field" style={{ gap: 2 }}><span className="label">For hosts and their teams</span><h2 id="portals-h">TrustiHost portals</h2></div>
            <div className="portal-cards">
              {PORTALS.map((p) => (
                <Link key={p.key} href={p.href} className="portal-card">
                  <span className="row" style={{ justifyContent: "space-between" }}><b>{p.name}</b><span className={`pill ${p.live ? "s-fixed" : "s-escalated"}`}>{p.live ? "Live" : "Coming soon"}</span></span>
                  <span className="muted small">{p.blurb}</span>
                  <span className="small" style={{ color: "var(--accent)", fontWeight: 700 }}>{p.live ? "Sign in →" : "See what's coming →"}</span>
                </Link>
              ))}
            </div>
          </section>
          <p className="muted small" style={{ textAlign: "center" }}>Run holiday lets? <Link href="/hosts">Try TrustiHost free for 30 days</Link></p>
        </div>
      </main>
      </div>
      <PortalRail />
    </>
  );
}
