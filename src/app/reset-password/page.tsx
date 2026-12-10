"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import AuthShell from "@/components/AuthShell";
import { api } from "@/components/client";
import { LANDLORD_FOOT, LANDLORD_PITCH } from "../landlord/shared";

/**
 * Forgot password, for hosts, their team, cleaners, maintenance and landlords.
 * Without a link: ask for the email and send the reset link. With a link (?t=…): choose a new password, then sign in.
 */
export default function Page() {
  return <Suspense fallback={null}><Reset /></Suspense>;
}

function Reset() {
  const q = useSearchParams();
  const token = q.get("t");
  const landlord = q.get("for") === "landlord";
  const signIn = landlord ? "/landlord" : "/staff";
  return (
    <AuthShell pitch={landlord ? LANDLORD_PITCH : undefined} foot={landlord ? LANDLORD_FOOT : undefined}>
      {token ? <NewPassword token={token} signIn={signIn} landlord={landlord} /> : <Ask landlord={landlord} signIn={signIn} start={q.get("email") ?? ""} />}
    </AuthShell>
  );
}

function Ask({ landlord, signIn, start }: { landlord: boolean; signIn: string; start: string }) {
  const [email, setEmail] = useState(start);
  const [sent, setSent] = useState(false);
  const [ready, setReady] = useState(true);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ ready: boolean }>("/api/password/forgot").then((r) => setReady(r.ready)).catch(() => {}); }, []);
  if (sent) return (
    <div className="panel">
      <span className="label">{landlord ? "Landlord Portal" : "TrustiHost"}</span>
      <h1>Check your email</h1>
      <p className="muted">If <b>{email}</b> has a {landlord ? "Landlord Portal" : "TrustiHost"} sign-in, we&apos;ve sent it a link to choose a new password. It works once and expires in 1 hour.</p>
      <p className="muted small">Nothing there after a few minutes? Check your spam folder, make sure the email address is the one you sign in with, or send it again.</p>
      <button className="btn big" onClick={() => setSent(false)}>Send it again</button>
      <a className="btn primary big" href={signIn}>Back to sign in</a>
    </div>
  );
  return (
    <form className="panel" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try { await api("/api/password/forgot", { body: { email, for: landlord ? "landlord" : "staff" } }); setSent(true); }
      catch (x) { setErr((x as Error).message); }
      setBusy(false);
    }}>
      <span className="label">{landlord ? "Landlord Portal" : "TrustiHost"}</span>
      <h1>Forgot your password?</h1>
      <p className="muted">Enter the email you sign in with and we&apos;ll email you a link to choose a new one.</p>
      {!ready && <p className="callout">Password reset by email isn&apos;t switched on yet. {landlord ? "Ask your property manager to send you a new link." : "Ask your host or an admin on your team to set a new password for you."}</p>}
      <div className="field"><label htmlFor="fp-e">Email</label><input id="fp-e" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></div>
      {err && <p className="callout" role="alert">{err}</p>}
      <button className="btn primary big" disabled={busy || !ready || !email}>{busy ? "Sending…" : "Email me a reset link"}</button>
      {!landlord && <p className="muted small">Cleaners and maintenance: on the TrustiHost iPhone app you can also sign in with a code texted to your mobile.</p>}
      <a className="au-switch" href={signIn}><span><b>Remembered it?</b><small>Back to sign in</small></span><i aria-hidden="true">→</i></a>
    </form>
  );
}

function NewPassword({ token, signIn, landlord }: { token: string; signIn: string; landlord: boolean }) {
  const [info, setInfo] = useState<{ email: string } | null>(null);
  const [linkErr, setLinkErr] = useState("");
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState("");
  const [done, setDone] = useState(false);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ email: string }>(`/api/password/reset?t=${encodeURIComponent(token)}`).then(setInfo).catch((x) => setLinkErr((x as Error).message));
  }, [token]);
  const again = `/reset-password${landlord ? "?for=landlord" : ""}`;
  if (done) return (
    <div className="panel">
      <span className="label">{landlord ? "Landlord Portal" : "TrustiHost"}</span>
      <h1>Password changed ✓</h1>
      <p className="callout ok">Your new password is saved. Sign in with it now. Anyone still signed in with your old password has been signed out.</p>
      <a className="btn primary big" href={signIn}>Sign in</a>
    </div>
  );
  if (linkErr) return (
    <div className="panel">
      <span className="label">{landlord ? "Landlord Portal" : "TrustiHost"}</span>
      <h1>This link can&apos;t be used</h1>
      <p className="callout">{linkErr}</p>
      <a className="btn primary big" href={again}>Send me a new link</a>
      <a className="btn big" href={signIn}>Back to sign in</a>
    </div>
  );
  return (
    <form className="panel" onSubmit={async (e) => {
      e.preventDefault(); setErr("");
      if (pw !== pw2) { setErr("The two passwords don't match."); return; }
      setBusy(true);
      try { await api("/api/password/reset", { body: { token, password: pw } }); setDone(true); }
      catch (x) { setErr((x as Error).message); setBusy(false); }
    }}>
      <span className="label">{landlord ? "Landlord Portal" : "TrustiHost"}</span>
      <h1>Choose a new password</h1>
      <p className="muted">{info ? <>For <b>{info.email}</b>.</> : "Checking your link…"}</p>
      <div className="field"><label htmlFor="np">New password <span className="req" aria-hidden="true">*</span></label>
        <input id="np" type="password" autoComplete="new-password" minLength={10} required value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        <span className={`small ${pw && pw.length < 10 ? "su-bad" : "muted"}`}>At least 10 characters.</span></div>
      <div className="field"><label htmlFor="np2">Type it again <span className="req" aria-hidden="true">*</span></label>
        <input id="np2" type="password" autoComplete="new-password" required value={pw2} onChange={(e) => setPw2(e.target.value)} aria-invalid={!!pw2 && pw2 !== pw} />
        {pw2 && <span className={`small ${pw2 === pw ? "su-good" : "su-bad"}`}>{pw2 === pw ? "✓ Passwords match" : "Passwords don't match yet"}</span>}</div>
      {err && <p className="callout" role="alert">{err}</p>}
      <button className="btn primary big" disabled={busy || !info || pw.length < 10 || pw !== pw2}>{busy ? "Saving…" : "Save new password"}</button>
    </form>
  );
}
