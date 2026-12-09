"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "@/components/client";

export type MfaStart = { mfa: true; ticket: string; to: string };
export const isMfa = (r: unknown): r is MfaStart => !!r && typeof r === "object" && (r as { mfa?: unknown }).mfa === true;

/** The "we've emailed you a code" step after a host's password is accepted. */
export default function EmailCode({ start, first, onDone, onBack, className = "panel" }: { start: MfaStart; first?: boolean; onDone: () => void; onBack: () => void; className?: string }) {
  const [t, setT] = useState(start);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [note, setNote] = useState("");
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  async function verify(c = code) {
    setBusy(true); setErr("");
    try { await api("/api/staff/login/verify", { body: { ticket: t.ticket, code: c } }); onDone(); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  async function resend() {
    setErr(""); setNote("");
    try { setT(await api<MfaStart>("/api/staff/login/resend", { body: { ticket: t.ticket } })); setCode(""); setNote("We've sent a new code. Use the newest email."); box.current?.focus(); }
    catch (x) { setErr((x as Error).message); }
  }
  return (
    <form className={className} onSubmit={(e) => { e.preventDefault(); verify(); }}>
      <span className="label">Check your email</span>
      <h1>Enter your code</h1>
      <p className="muted">We&apos;ve emailed a 6-digit code to <b>{t.to}</b>. {first ? "This confirms your email address." : "For your security we ask for a new code once a week."}</p>
      <div className="field"><label htmlFor="mfa-code">6-digit code <span className="req" aria-hidden="true">*</span></label>
        <div className="code-cells" onClick={() => box.current?.focus()}>
          <input id="mfa-code" ref={box} className="code-real" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} aria-describedby="mfa-help"
            onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 6); setCode(v); if (v.length === 6 && !busy) verify(v); }} />
          {[0, 1, 2, 3, 4, 5].map((i) => <span key={i} aria-hidden="true" className={`code-cell${code[i] ? " full" : ""}${i === Math.min(code.length, 5) ? " on" : ""}`}>{code[i] ?? ""}</span>)}
        </div></div>
      {note && <p className="callout ok small">{note}</p>}
      {err && <p className="callout">{err}</p>}
      <button className="btn primary big" disabled={busy || code.length !== 6}>{busy ? "Checking…" : "Sign in"}</button>
      <p className="muted small" id="mfa-help">Can&apos;t see it? Check your spam or junk folder. It comes from TrustiHost and expires in 10 minutes.</p>
      <div className="row" style={{ gap: 16, flexWrap: "wrap" }}>
        <button type="button" className="ap-link small" onClick={resend}>Send a new code</button>
        <button type="button" className="ap-link small" onClick={onBack}>Use a different account</button>
      </div>
    </form>
  );
}
