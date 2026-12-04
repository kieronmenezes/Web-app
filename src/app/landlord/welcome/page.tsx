"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/components/client";

export default function Welcome() { return <Suspense><Inner /></Suspense>; }

function Inner() {
  const token = useSearchParams().get("t") ?? "";
  const [info, setInfo] = useState<{ name: string; email: string; host: string } | null>(null);
  const [err, setErr] = useState(""); const [pw, setPw] = useState(""); const [pw2, setPw2] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ name: string; email: string; host: string }>(`/api/landlord/welcome?t=${encodeURIComponent(token)}`).then(setInfo).catch((e) => setErr(e.message)); }, [token]);
  return (
    <main className="ll-page">
      <form className="ios-card ll-login" onSubmit={async (e) => {
        e.preventDefault(); if (pw !== pw2) { setErr("The two passwords don't match."); return; }
        setBusy(true); setErr("");
        try { await api("/api/landlord/welcome", { body: { token, password: pw } }); window.location.href = "/landlord"; } catch (x) { setErr((x as Error).message); setBusy(false); }
      }}>
        <span className="label">Landlord Portal{info ? ` · ${info.host}` : ""}</span>
        <h1>{info ? `Welcome, ${info.name.split(" ")[0]}` : "Welcome"}</h1>
        {info ? <>
          <p className="muted small">{info.host} has set up your Landlord Portal. Choose a password and you&apos;ll see who&apos;s staying at your home, what each stay paid, and your monthly statements.</p>
          <div className="field"><label htmlFor="w-e">Email (your sign-in)</label><input id="w-e" value={info.email} disabled /></div>
          <div className="field"><label htmlFor="w-p">Choose a password (10+ characters)</label><input id="w-p" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          <div className="field"><label htmlFor="w-p2">Type it again</label><input id="w-p2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
          <button className="ios-btn cl-big" disabled={busy || pw.length < 10}>{busy ? "Saving…" : "Open my portal"}</button>
        </> : !err && <p className="muted">Checking your link…</p>}
        {err && <p className="callout" role="alert">{err}</p>}
      </form>
    </main>
  );
}
