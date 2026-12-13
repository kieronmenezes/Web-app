"use client";
import { confirmBox } from "@/lib/dialog";
import { useEffect, useState } from "react";
import { api } from "./client";

type Status = { connected: boolean; sid: string | null; number: string | null; tokenEnd: string | null; hookUrl: string; lastHook: { at: string; result: string } | null };
type Link = { ok: boolean; done: string[]; problem?: string };

function LastContact({ h }: { h: Status["lastHook"] }) {
  if (!h) return <p className="wa-status warn">⚪ Twilio hasn&apos;t sent TrustiHost any messages yet. Tap <b>Set up Twilio for me</b>, then send your number a WhatsApp message.</p>;
  const at = new Date(h.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  if (h.result?.startsWith("number:")) return <p className="wa-status bad">🟠 Messages are arriving at <b>{h.result.slice(7)}</b>, but TrustiHost sends replies from the number saved here. Tap <b>Change</b> and enter {h.result.slice(7)} as your WhatsApp business number, or replies won&apos;t send.</p>;
  if (h.result === "ok") return <p className="wa-status ok">🟢 Working. Last message from Twilio: {at}.</p>;
  return <p className="wa-status bad">🔴 Twilio tried to send a message at {at}, but TrustiHost turned it away: {h.result === "wrong_account"
    ? "it came from a different Twilio account than the Account SID saved here. Enter the Account SID and Auth Token of the account your WhatsApp number is in."
    : "the Auth Token saved here doesn't match your Twilio account's current one. Copy it again from the Twilio Console home page and save it here."}</p>;
}

/** Where a host connects their own WhatsApp business number (through their Twilio account). Admins only. */
export default function WhatsAppConnect({ onChange }: { onChange?: () => void }) {
  const [st, setSt] = useState<Status | null>(null);
  const [edit, setEdit] = useState(false);
  const [sid, setSid] = useState(""), [token, setToken] = useState(""), [num, setNum] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [msg, setMsg] = useState(""), [copied, setCopied] = useState(false);
  const [link, setLink] = useState<Link | null>(null);
  const load = () => api<Status>("/api/whatsapp/settings").then((d) => { setSt(d); setSid(d.sid ?? ""); setNum(d.number ?? ""); setEdit(!d.connected); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (!st) return err ? <p className="callout">{err}</p> : <p className="muted">Loading…</p>;

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(""); setMsg("");
    try { const r = await api<{ link: Link }>("/api/whatsapp/settings", { body: { sid, token, number: num } }); setToken(""); await load(); setLink(r.link); setMsg("Connected."); onChange?.(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  async function disconnect() {
    if (!(await confirmBox("Disconnect WhatsApp? Your conversations stay in TrustiHost, but new messages won't arrive."))) return;
    setBusy(true); try { await api("/api/whatsapp/settings", { method: "DELETE" }); await load(); setMsg(""); onChange?.(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  async function relink() {
    setBusy(true); setErr(""); setLink(null);
    try { setLink((await api<{ link: Link }>("/api/whatsapp/settings", { method: "PUT" })).link); await load(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  const copy = async () => { try { await navigator.clipboard.writeText(st.hookUrl); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* select it instead */ } };

  return (
    <section className="panel wa-connect">
      <h3><span className="wa-dot" aria-hidden="true" /> WhatsApp</h3>
      {st.connected && !edit ? (
        <>
          <p>Connected: <b>{st.number}</b> <span className="muted small">(Twilio account {st.sid?.slice(0, 6)}…, key ending {st.tokenEnd})</span></p>
          <LastContact h={st.lastHook} />
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn primary small" onClick={relink} disabled={busy}>{busy ? "Talking to Twilio…" : "Set up Twilio for me"}</button>
            <button type="button" className="btn small" onClick={load}>Check again</button>
            <button type="button" className="btn small" onClick={() => setEdit(true)}>Change</button>
            <button type="button" className="btn small" onClick={disconnect} disabled={busy}>Disconnect</button>
          </div>
        </>
      ) : (
        <form className="field" style={{ gap: 12 }} onSubmit={save}>
          <p className="muted small">Use your own WhatsApp business number through your Twilio account. Guests message that number, and you reply from TrustiHost. Find your Account SID and Auth Token on the Twilio Console home page.</p>
          <div className="field"><label htmlFor="wa-sid">Twilio Account SID</label><input id="wa-sid" autoComplete="off" spellCheck={false} value={sid} onChange={(e) => setSid(e.target.value.trim())} placeholder="AC…" /></div>
          <div className="field"><label htmlFor="wa-token">Twilio Auth Token</label><input id="wa-token" type="password" autoComplete="new-password" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value.trim())} placeholder={st.connected ? "Leave blank to keep the saved one" : "32 letters and numbers"} />
            <span className="muted small">Stored encrypted. Nobody can see it again, including you.</span></div>
          <div className="field"><label htmlFor="wa-num">WhatsApp business number</label><input id="wa-num" type="tel" value={num} onChange={(e) => setNum(e.target.value)} placeholder="07700 900123" />
            <span className="muted small">The number guests message, as set up in Twilio → Messaging → Senders → WhatsApp senders.</span></div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn primary small" disabled={busy}>{busy ? "Checking with Twilio…" : st.connected ? "Save changes" : "Connect WhatsApp"}</button>
            {st.connected && <button type="button" className="btn small" onClick={() => { setEdit(false); setErr(""); }}>Cancel</button>}
          </div>
        </form>
      )}
      {err && <p className="callout">{err}</p>}
      {msg && <p className="callout ok">{msg}</p>}
      {link && (link.ok
        ? <div className="callout ok"><b>Twilio is set up.</b>{link.done.map((d, i) => <p key={i} className="small" style={{ margin: "4px 0 0" }}>✓ {d}</p>)}<p className="small" style={{ margin: "6px 0 0" }}>Now send your WhatsApp number a message from your phone, then tap <b>Check again</b>.</p></div>
        : <div className="callout">{link.done.map((d, i) => <p key={i} className="small" style={{ margin: "0 0 4px" }}>✓ {d}</p>)}<b>Couldn&apos;t finish setting up Twilio.</b> {link.problem}</div>)}
      {st.connected && (
        <details className="wa-hook" open={!!link && !link.ok}>
          <summary><b>Set it up by hand instead</b></summary>
          <ol className="small">
            <li>In Twilio, go to <b>Messaging → Senders → WhatsApp senders</b> and open your number. (Testing with the Sandbox? Use <b>Messaging → Try it out → WhatsApp sandbox settings</b>.)</li>
            <li>In <b>Webhook URL for incoming messages</b> (Sandbox: <b>When a message comes in</b>), paste this address and choose <b>POST</b>:</li>
          </ol>
          <div className="wa-url"><code>{st.hookUrl}</code><button type="button" className="btn small" onClick={copy}>{copied ? "Copied" : "Copy"}</button></div>
          <p className="muted small">Save in Twilio. If your number is in a Messaging Service, also open Messaging → Services → your service → Integration and choose &quot;Defer to sender&apos;s webhook&quot;. Then send your number a WhatsApp message and tap Check again.</p>
        </details>
      )}
    </section>
  );
}
