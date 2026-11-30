"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Header from "@/components/Header";
import { api, savedReports, ago, type SavedReport } from "@/components/client";

type Prop = { name: string; slug: string; city: string };

export default function Home() {
  const router = useRouter();
  const [props, setProps] = useState<Prop[] | null>(null);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState("");
  const [mine, setMine] = useState<SavedReport[]>([]);

  useEffect(() => {
    setMine(savedReports());
    api<{ properties: Prop[] }>("/api/properties").then((d) => setProps(d.properties)).catch((e) => setErr(e.message));
  }, []);

  return (
    <>
      <Header />
      <main className="wrap">
        <div className="col">
          <div className="field" style={{ gap: 8 }}>
            <span className="label">Guest maintenance</span>
            <h1>Something not working at your stay?</h1>
            <p className="muted">Report it here with a photo. Our assistant will try to help you fix it straight away, and if it can&apos;t, the maintenance team takes over in the same chat.</p>
          </div>

          <section className="panel">
            <h3>Where are you staying?</h3>
            {err && <p className="callout">{err}</p>}
            {props === null && !err && <p className="muted">Loading properties…</p>}
            {props && props.length === 0 && <p className="muted">No properties are set up yet. If you&apos;re a guest, scan the QR code in your property instead.</p>}
            {props && props.length > 0 && (
              <form className="field" onSubmit={(e) => { e.preventDefault(); if (pick) router.push(`/p/${pick}`); }}>
                <label htmlFor="prop">Your property</label>
                <select id="prop" value={pick} onChange={(e) => setPick(e.target.value)}>
                  <option value="" disabled>Choose your property</option>
                  {props.map((p) => <option key={p.slug} value={p.slug}>{p.city ? `${p.name} · ${p.city}` : p.name}</option>)}
                </select>
                <button className="btn primary big" disabled={!pick}>Report an issue</button>
              </form>
            )}
            <p className="muted small">Tip: there&apos;s a QR code in your property that opens this page with your property already chosen.</p>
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
          <p className="muted small" style={{ textAlign: "center" }}>Maintenance team? <Link href="/staff">Sign in to the portal</Link></p>
        </div>
      </main>
    </>
  );
}
