"use client";
import { useEffect, useState } from "react";
import { api } from "./client";

type Status = { connected: boolean; sid: string | null; number: string | null; tokenEnd: string | null; hookUrl: string };

/** Where a host connects their own WhatsApp business number (through their Twilio account). Admins only. */
export default function WhatsAppConnect({ onChange }: { onChange?: () => void }) {
  const [st, setSt] = useState<Status | null>(null);
  const [edit, setEdit] = useState(false);
  const [sid, setSid] = useState(""), [token, setToken] = useState(""), [num, setNum] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [msg, setMsg] = useState(""), [copied, setCopied] = useState(false);
  const load = () => api<Status>("/api/whatsapp/settings").then((d) => { setSt(d); setSid(d.sid ?? ""); setNum(d.number ?? ""); setEdit(!d.connected); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (!st) return err ? <p className="callout">{err}</p> : <p className="muted">Loading…</p>;

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(""); setMsg("");
    try { await api("/api/whatsapp/settings", { body: { sid, token, number: num } }); setToken(""); await load(); setMsg("Connected. Now paste the address below into Twilio."); onChange?.(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  async function disconnect() {
    if (!confirm("Disconnect WhatsApp? Your conversations stay in TrustiHost, but new messages won't arrive.")) return;
    setBusy(true); try { await api("/api/whatsapp/settings", { method: "DELETE" }); await load(); setMsg(""); onChange?.(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  const copy = async () => { try { await navigator.clipboard.writeText(st.hookUrl); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* select it instead */ } };

  return (
    <section className="panel wa-connect">
      <h3><span className="wa-dot" aria-hidden="true" /> WhatsApp</h3>
      {st.connected && !edit ? (
        <>
          <p>Connected: <b>{st.number}</b> <span className="muted small">(Twilio account {st.sid?.slice(0, 6)}…, key ending {st.tokenEnd})</span></p>
          <div className="row" style={{ gap: 8 }}>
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
          <div className="field"><label htmlFor="wa-num">WhatsApp business number</label><input id="wa-num" type="tel" value={num} onChange={(e) => setNum(e.target.value)} placeholder="+44 7700 900123" />
            <span className="muted small">The number guests message, as set up in Twilio → Messaging → Senders → WhatsApp senders.</span></div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn primary small" disabled={busy}>{busy ? "Checking with Twilio…" : st.connected ? "Save changes" : "Connect WhatsApp"}</button>
            {st.connected && <button type="button" className="btn small" onClick={() => { setEdit(false); setErr(""); }}>Cancel</button>}
          </div>
        </form>
      )}
      {err && <p className="callout">{err}</p>}
      {msg && <p className="callout ok">{msg}</p>}
      {st.connected && (
        <div className="wa-hook">
          <b>Last step: tell Twilio where to send guests&apos; messages</b>
          <ol className="small">
            <li>In Twilio, go to <b>Messaging → Senders → WhatsApp senders</b> and open your number. (Testing with the Sandbox? Use <b>Messaging → Try it out → WhatsApp sandbox settings</b>.)</li>
            <li>In <b>Webhook URL for incoming messages</b> (Sandbox: <b>When a message comes in</b>), paste this address and choose <b>POST</b>:</li>
          </ol>
          <div className="wa-url"><code>{st.hookUrl}</code><button type="button" className="btn small" onClick={copy}>{copied ? "Copied" : "Copy"}</button></div>
          <p className="muted small">Save in Twilio, then send your number a WhatsApp message to check it arrives in the WhatsApp Inbox.</p>
        </div>
      )}
    </section>
  );
}
