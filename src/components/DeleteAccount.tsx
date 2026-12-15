"use client";
import { useEffect, useState } from "react";
import { api } from "./client";

/** "Delete my account": removes this login, or for the last admin closes the whole TrustiHost account. */
export default function DeleteAccount() {
  const [scope, setScope] = useState<"login" | "account" | null>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { if (open && !scope) api<{ scope: "login" | "account" }>("/api/staff/delete-account").then((r) => setScope(r.scope)).catch((e) => setErr((e as Error).message)); }, [open, scope]);
  async function go() {
    setBusy(true); setErr("");
    try { await api("/api/staff/delete-account", { body: { confirm: typed } }); window.location.replace("/app?deleted=1"); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <section className="ios-card da">
      <h2>Delete my account</h2>
      {!open ? <>
        <p className="muted small">Permanently remove your TrustiHost login and personal details. See our <a href="/privacy">privacy policy</a>.</p>
        <button className="btn small da-red" onClick={() => setOpen(true)}>Delete my account…</button>
      </> : <>
        {scope === "account" ? <p className="small"><b>You&apos;re the only admin, so this closes your whole TrustiHost account.</b> Your subscription is cancelled straight away, everyone on your team is signed out, and your listings, bookings and other data are removed within 30 days. This can&apos;t be undone.</p>
          : scope === "login" ? <p className="small"><b>This removes your login and personal details.</b> Your team&apos;s TrustiHost account and its listings stay as they are. This can&apos;t be undone.</p>
          : <p className="muted small">Checking…</p>}
        <label className="field small">Type <b>DELETE</b> to confirm
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoCapitalize="characters" autoComplete="off" />
        </label>
        {err && <p className="callout small">{err}</p>}
        <div className="row" style={{ gap: 8 }}>
          <button className="btn small da-red solid" disabled={busy || !scope || typed.trim().toUpperCase() !== "DELETE"} onClick={go}>{busy ? "Deleting…" : "Delete permanently"}</button>
          <button className="btn small" disabled={busy} onClick={() => { setOpen(false); setTyped(""); setErr(""); }}>Cancel</button>
        </div>
      </>}
    </section>
  );
}
