"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/components/client";
import { isMfa, type MfaStart } from "@/components/EmailCode";
import { markAppMode } from "@/components/app-mode";
import Loader from "@/components/Loader";

/** Where to go after opening: the page asked for, else cleaners to their cleans and hosts (Home Screen app) to their portal. */
function landing(me?: { cleaning_only?: boolean; maintenance_only?: boolean } | null) {
  const next = new URLSearchParams(window.location.search).get("next");
  if (next && next.startsWith("/") && !next.startsWith("//")) return next;
  if (me?.maintenance_only) return "/staff";
  return me && !me.cleaning_only ? "/home" : "/cleaning";
}

/** Where the TrustiHost iPhone app opens. Signed-in people go straight to their cleans; everyone else signs in here. */
export default function AppHome() {
  const [state, setState] = useState<"loading" | "signin">("loading");
  const router = useRouter();
  useEffect(() => {
    markAppMode();
    // A landlord who opens the home-screen app lands in their own portal, not the team sign-in.
    const landlordOrSignIn = () => api<{ me: unknown }>("/api/landlord/me").then((l) => (l.me ? window.location.replace("/landlord") : setState("signin"))).catch(() => setState("signin"));
    api<{ me: { cleaning_only?: boolean; maintenance_only?: boolean } | null }>("/api/staff/me").then((r) => (r.me ? router.replace(landing(r.me)) : landlordOrSignIn())).catch(landlordOrSignIn);
  }, [router]);
  return (
    <main className="ap">
      <div className="ap-top">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-ink.png" alt="TrustiHost" width={170} height={31} />
      </div>
      {state === "loading" ? <Loader text="Opening…" /> : <SignIn />}
    </main>
  );
}

function SignIn() {
  const [mode, setMode] = useState<"phone" | "code" | "email" | "mail">("phone");
  const [mfa, setMfa] = useState<MfaStart | null>(null);
  const [phone, setPhone] = useState(""), [code, setCode] = useState("");
  const [email, setEmail] = useState(""), [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [note, setNote] = useState("");
  const codeBox = useRef<HTMLInputElement>(null);
  useEffect(() => { if (mode === "code" || mode === "mail") codeBox.current?.focus(); }, [mode]);
  const done = async () => { const r = await api<{ me: { cleaning_only?: boolean; maintenance_only?: boolean } | null }>("/api/staff/me").catch(() => ({ me: null })); window.location.replace(landing(r.me)); };
  const run = (f: () => Promise<void>) => async (e?: React.FormEvent) => {
    e?.preventDefault(); setBusy(true); setErr("");
    try { await f(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  const sendCode = run(async () => { await api("/api/staff/code", { body: { phone } }); setCode(""); setMode("code"); setNote(`We've texted a 6-digit code to ${phone}.`); });
  const verifyMail = run(async () => { await api("/api/staff/login/verify", { body: { ticket: mfa?.ticket, code } }); await done(); });
  const resendMail = run(async () => { const r = await api<MfaStart>("/api/staff/login/resend", { body: { ticket: mfa?.ticket } }); setMfa(r); setCode(""); setNote(`We've sent a new code to ${r.to}. Use the newest email.`); });
  const verify = run(async () => { await api("/api/staff/code/verify", { body: { phone, code } }); await done(); });
  const login = run(async () => {
    try {
      const r = await api("/api/staff/login", { body: { email, password: pw } });
      // Hosts: a code is emailed the first time, then once a week.
      if (isMfa(r)) { setMfa(r); setCode(""); setNote(`We've emailed a 6-digit code to ${r.to}.`); setMode("mail"); return; }
    }
    catch (x) {
      // A landlord using the app's sign-in: take them to their own portal.
      if (await api("/api/landlord/login", { body: { email, password: pw } }).then(() => true).catch(() => false)) { window.location.replace("/landlord"); return; }
      throw x;
    }
    await done();
  });

  return (
    <div className="ap-card">
      {mode === "phone" && <form onSubmit={sendCode}>
        <h1>Sign in</h1>
        <p className="ap-sub">Use the mobile number your host added you with. We&apos;ll text you a code.</p>
        <label htmlFor="ap-ph">Mobile number</label>
        <input id="ap-ph" type="tel" inputMode="tel" autoComplete="tel" placeholder="07700 900123" value={phone} onChange={(e) => setPhone(e.target.value)} />
        {err && <p className="ap-err" role="alert">{err}</p>}
        <button className="ap-btn" disabled={busy || phone.replace(/\D/g, "").length < 9}>{busy ? "Sending…" : "Text me a code"}</button>
        <button type="button" className="ap-link" onClick={() => { setErr(""); setMode("email"); }}>Sign in with email and password instead</button>
      </form>}

      {mode === "code" && <form onSubmit={verify}>
        <h1>Enter your code</h1>
        <p className="ap-sub">{note}</p>
        <label htmlFor="ap-code">6-digit code</label>
        <input id="ap-code" ref={codeBox} className="ap-code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••"
          value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
        {err && <p className="ap-err" role="alert">{err}</p>}
        <button className="ap-btn" disabled={busy || code.length !== 6}>{busy ? "Checking…" : "Sign in"}</button>
        <div className="ap-row">
          <button type="button" className="ap-link" onClick={() => { setErr(""); setMode("phone"); }}>Change number</button>
          <button type="button" className="ap-link" disabled={busy} onClick={() => sendCode()}>Send a new code</button>
        </div>
      </form>}

      {mode === "mail" && <form onSubmit={verifyMail}>
        <h1>Check your email</h1>
        <p className="ap-sub">{note} It expires in 10 minutes. Can&apos;t see it? Check your spam folder.</p>
        <label htmlFor="ap-mcode">6-digit code</label>
        <input id="ap-mcode" ref={codeBox} className="ap-code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••"
          value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
        {err && <p className="ap-err" role="alert">{err}</p>}
        <button className="ap-btn" disabled={busy || code.length !== 6}>{busy ? "Checking…" : "Sign in"}</button>
        <div className="ap-row">
          <button type="button" className="ap-link" onClick={() => { setErr(""); setPw(""); setMode("email"); }}>Back</button>
          <button type="button" className="ap-link" disabled={busy} onClick={() => resendMail()}>Send a new code</button>
        </div>
      </form>}

      {mode === "email" && <form onSubmit={login}>
        <h1>Sign in</h1>
        <p className="ap-sub">For hosts and anyone who was given a password.</p>
        <label htmlFor="ap-em">Email</label>
        <input id="ap-em" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        <label htmlFor="ap-pw">Password</label>
        <input id="ap-pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        {err && <p className="ap-err" role="alert">{err}</p>}
        <button className="ap-btn" disabled={busy || !email || !pw}>{busy ? "Signing in…" : "Sign in"}</button>
        <button type="button" className="ap-link" onClick={() => { setErr(""); setMode("phone"); }}>Sign in with my mobile number instead</button>
      </form>}
      <p className="ap-foot">Not on a team yet? Ask your host to add you in TrustiHost and text you an invite.</p>
    </div>
  );
}
