"use client";
import { confirmBox } from "@/lib/dialog";
import { useEffect, useState } from "react";
import { api } from "./client";

type Status = { connected: boolean; sid: string | null; number: string | null; tokenEnd: string | null; hookUrl: string; lastHook: { at: string; result: string } | null };
type Link = { ok: boolean; done: string[]; problem?: string };

type Health = { tone: "ok" | "warn" | "bad"; pill: string; text: React.ReactNode; fixNumber?: string };
function health(h: Status["lastHook"]): Health {
  if (!h) return { tone: "warn", pill: "Waiting for first message", text: <>Send your WhatsApp number a message from your phone, then press <b>Check connection</b>.</> };
  const at = new Date(h.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  if (h.result?.startsWith("number:")) return { tone: "bad", pill: "Needs attention", fixNumber: h.result.slice(7),
    text: <>Guests are messaging <b>{h.result.slice(7)}</b>, but replies are set to go from a different number. Use that number so your replies reach guests.</> };
  if (h.result === "ok") return { tone: "ok", pill: "Working", text: <>Messages are coming in. Last one {at}.</> };
  return { tone: "bad", pill: "Needs attention", text: h.result === "wrong_account"
    ? <>Messages are coming from a different Twilio account. Update your Twilio details under <b>Change details</b>.</>
    : <>Your Twilio Auth Token has changed. Paste the new one under <b>Change details</b>.</> };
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

  const hl = st.connected ? health(st.lastHook) : null;
  async function applyNumber(n: string) {
    setBusy(true); setErr(""); setMsg("");
    try { await api("/api/whatsapp/settings", { body: { sid: st!.sid ?? sid, token: "", number: n } }); await load(); setMsg(`Replies now go from ${n}.`); onChange?.(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <section className="wa-card">
      {st.connected && !edit && hl ? (
        <>
          <div className="wa-top">
            <div className="grow"><span className="muted small">Business number</span><b className="wa-num">{st.number}</b></div>
            <span className={`wa-pill ${hl.tone}`}>{hl.pill}</span>
          </div>
          <div className={`wa-note ${hl.tone}`}>
            <span className="wa-ic" aria-hidden="true">{hl.tone === "ok" ? "✓" : "!"}</span>
            <p>{hl.text}</p>
          </div>
          <div className="wa-actions">
            {hl.fixNumber && <button type="button" className="btn primary small" disabled={busy} onClick={() => applyNumber(hl.fixNumber!)}>{busy ? "Saving…" : `Use ${hl.fixNumber}`}</button>}
            {hl.tone !== "ok" && !hl.fixNumber && <button type="button" className="btn primary small" onClick={relink} disabled={busy}>{busy ? "Fixing…" : "Fix automatically"}</button>}
            <button type="button" className="btn small" onClick={load}>Check connection</button>
            <span className="grow" />
            <button type="button" className="linkish small" onClick={() => setEdit(true)}>Change details</button>
            <button type="button" className="linkish small wa-danger" onClick={disconnect} disabled={busy}>Disconnect</button>
          </div>
        </>
      ) : (
        <form className="field" style={{ gap: 12 }} onSubmit={save}>
          <p className="muted small" style={{ margin: 0 }}>Guests message your WhatsApp business number and you reply from TrustiHost. It connects through your Twilio account: find your Account SID and Auth Token on the Twilio Console home page.</p>
          <div className="field"><label htmlFor="wa-num">WhatsApp business number</label><input id="wa-num" type="tel" value={num} onChange={(e) => setNum(e.target.value)} placeholder="07700 900123" /></div>
          <div className="wa-two">
            <div className="field"><label htmlFor="wa-sid">Twilio Account SID</label><input id="wa-sid" autoComplete="off" spellCheck={false} value={sid} onChange={(e) => setSid(e.target.value.trim())} placeholder="AC…" /></div>
            <div className="field"><label htmlFor="wa-token">Twilio Auth Token</label><input id="wa-token" type="password" autoComplete="new-password" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value.trim())} placeholder={st.connected ? "Leave blank to keep" : "32 letters and numbers"} /></div>
          </div>
          <p className="muted small" style={{ margin: 0 }}>Your Auth Token is stored encrypted and never shown again.</p>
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
          <summary>Advanced: Twilio setup</summary>
          <p className="muted small">Twilio account {st.sid?.slice(0, 6)}…, Auth Token ending {st.tokenEnd}. <button type="button" className="linkish small" onClick={relink} disabled={busy}>Set up Twilio automatically again</button></p>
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
