"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/components/client";

export default function Welcome() { return <Suspense><Inner /></Suspense>; }

type Info = { name: string; email: string; host: string; ready: boolean };

/**
 * The link a landlord is sent. First time: choose a password. Any time after (or if the link is old): it becomes a sign-in
 * page, so the text message keeps working as their way in. Already signed in: straight to the portal.
 */
function Inner() {
  const token = useSearchParams().get("t") ?? "";
  const [info, setInfo] = useState<Info | null>(null);
  const [linkErr, setLinkErr] = useState("");
  const [err, setErr] = useState(""); const [pw, setPw] = useState(""); const [pw2, setPw2] = useState(""); const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    api<{ me: unknown }>("/api/landlord/me").then((r) => { if (r.me) window.location.replace("/landlord"); else setChecked(true); }).catch(() => setChecked(true));
    api<Info>(`/api/landlord/welcome?t=${encodeURIComponent(token)}`).then((d) => { setInfo(d); setEmail(d.email); }).catch((e) => setLinkErr(e.message));
  }, [token]);
  const signIn = !!linkErr || !!info?.ready;
  if (!checked || (!info && !linkErr)) return <main className="ll-page"><p className="muted ll-login">Checking your link…</p></main>;
  return (
    <main className="ll-page">
      <form className="ios-card ll-login" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr("");
        try {
          if (signIn) await api("/api/landlord/login", { body: { email, password: pw } });
          else { if (pw !== pw2) { setErr("The two passwords don't match."); setBusy(false); return; } await api("/api/landlord/welcome", { body: { token, password: pw } }); }
          window.location.href = "/landlord";
        } catch (x) { setErr((x as Error).message); setBusy(false); }
      }}>
        <span className="label">Landlord Portal{info ? ` · ${info.host}` : ""}</span>
        {signIn ? <>
          <h1>{info ? `Welcome back, ${info.name.split(" ")[0]}` : "Sign in"}</h1>
          {linkErr ? <p className="muted small">{linkErr}</p> : <p className="muted small">You&apos;ve already chosen your password. Sign in, and you&apos;ll stay signed in on this phone or computer.</p>}
          <div className="field"><label htmlFor="w-e">Email</label><input id="w-e" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div className="field"><label htmlFor="w-p">Password</label><input id="w-p" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          <button className="ios-btn cl-big" disabled={busy || !email || !pw}>{busy ? "Signing in…" : "Sign in"}</button>
          <p className="muted small">Forgotten your password? Ask {info?.host ?? "your property manager"} to send you a new link.</p>
        </> : info && <>
          <h1>Welcome, {info.name.split(" ")[0]}</h1>
          <p className="muted small">{info.host} has set up your Landlord Portal. Choose a password and you&apos;ll see who&apos;s staying at your home, what each stay paid, and your monthly statements. Keep this link: you can tap it again any time to sign in.</p>
          <div className="field"><label htmlFor="w-e">Email (your sign-in)</label><input id="w-e" value={info.email} disabled /></div>
          <div className="field"><label htmlFor="w-p">Choose a password (10+ characters)</label><input id="w-p" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          <div className="field"><label htmlFor="w-p2">Type it again</label><input id="w-p2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
          <button className="ios-btn cl-big" disabled={busy || pw.length < 10}>{busy ? "Saving…" : "Open my portal"}</button>
        </>}
        {err && <p className="callout" role="alert">{err}</p>}
      </form>
    </main>
  );
}
