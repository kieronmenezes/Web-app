"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import StaffGate, { type Me } from "@/components/StaffGate";
import WhatsAppConnect from "@/components/WhatsAppConnect";
import { api, poll } from "@/components/client";

type Thread = { id: string; phone: string; name: string; property: string | null; last_message_at: string; last_preview: string | null; last_incoming: boolean | null; unread: boolean; archived: boolean; open: boolean };
type List = { number: string; threads: Thread[]; unread: number };
type Msg = { id: string; incoming: boolean; body: string; media: { type: string; url: string }[]; status: string | null; error: string | null; sender: string | null; template: string | null; sent_at: string };
type Detail = {
  thread: { id: string; phone: string; name: string; property_id: string | null; archived: boolean; open: boolean; closesAt: string | null };
  messages: Msg[]; property: { id: string; name: string; city: string } | null; issues: { id: string; ref: number; title: string }[];
};
type Template = { sid: string; name: string; body: string; variables: string[]; category: string | null };
type Filter = "all" | "unread" | "archived";

const initials = (n: string) => n.replace(/[^\p{L}\s]/gu, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "☺";
const who = (t: { name: string; phone: string }) => t.name || t.phone;
function when(iso: string) {
  const d = new Date(iso), n = new Date();
  if (d.toDateString() === n.toDateString()) return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (n.getTime() - d.getTime() < 6 * 86400000) return d.toLocaleDateString("en-GB", { weekday: "short" });
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
const TICKS: Record<string, string> = { queued: "🕓", sending: "🕓", sent: "✓", delivered: "✓✓", read: "✓✓", failed: "⚠️", undelivered: "⚠️" };

export default function WhatsAppPage() {
  return <StaffGate>{(me, services, _a, refresh) => <main className="wrap"><div className="wide ib-page ios">
    {services.whatsapp ? <Inbox me={me} /> : <Setup me={me} onDone={refresh} />}
  </div></main>}</StaffGate>;
}

function Setup({ me, onDone }: { me: Me; onDone: () => void }) {
  return (
    <div className="col" style={{ gap: 18, margin: "0 auto" }}>
      <div className="field" style={{ gap: 4 }}><span className="label">WhatsApp Inbox</span><h1>Message guests on WhatsApp</h1>
        <p className="muted">Connect your WhatsApp business number and every guest message lands here. Your whole team can reply from TrustiHost, and you get an alert the moment a guest writes.</p></div>
      {me.is_admin ? <WhatsAppConnect onChange={onDone} /> : <p className="callout">Ask an admin on your account to connect your WhatsApp number in Settings.</p>}
    </div>
  );
}

function Inbox({ me }: { me: Me }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [data, setData] = useState<List | null>(null);
  const [err, setErr] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const load = useCallback(() => api<List>(`/api/whatsapp?filter=${filter}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`).then((d) => { setData(d); setErr(""); }).catch((e) => setErr(e.message)), [filter, q]);
  useEffect(() => { const t = setTimeout(load, q ? 200 : 0); return () => clearTimeout(t); }, [load, q]);
  useEffect(() => poll(load, 10000), [load]);
  useEffect(() => { const id = new URLSearchParams(window.location.search).get("c"); if (id) setSelected(id); }, []);
  const select = useCallback((id: string | null) => {
    setSelected(id); setStarting(false);
    const u = new URL(window.location.href); if (id) u.searchParams.set("c", id); else u.searchParams.delete("c"); window.history.replaceState(null, "", u);
  }, []);
  const rows = data?.threads ?? null;
  const FILTERS: [Filter, string][] = [["all", "All"], ["unread", "Unread"], ["archived", "Archived"]];

  return (
    <div className={`ib ux wa${selected || starting ? " has-job" : ""}`}>
      <aside className="ib-list">
        <div className="ib-head">
          <div className="row" style={{ alignItems: "center" }}>
            <h1>WhatsApp Messages</h1>
            <button className="ios-btn wa-new" onClick={() => { setSelected(null); setStarting(true); }}>+ New chat</button>
          </div>
          <p className="ux-src"><span className="wa-dot" aria-hidden="true" />{data ? data.number : "Connecting…"}</p>
          <div className="ios-search">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13zM15.5 15.5 20 20" /></svg>
            <input type="search" aria-label="Search WhatsApp conversations" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search names, numbers, homes, messages" />
          </div>
          <div className="ib-filters" role="group" aria-label="Filter">
            {FILTERS.map(([k, l]) => <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)} className={k === "unread" && data?.unread ? "hot" : ""}>{l}{k === "unread" && data?.unread ? <span className="n">{data.unread}</span> : null}</button>)}
          </div>
        </div>
        {err && <p className="callout" style={{ margin: "0 12px" }}>{err}</p>}
        {rows === null ? <p className="muted ib-empty">Loading…</p> : rows.length === 0 ? (
          <div className="ib-empty"><span className="ib-empty-ic">✓</span>
            <b>{q ? "No matches" : filter === "unread" ? "All caught up" : "No WhatsApp conversations yet"}</b>
            <span className="muted small">{q ? "Try another word." : `When a guest messages ${data?.number ?? "your number"}, it appears here.`}</span></div>
        ) : (
          <div className="ib-rows" role="list">
            {rows.map((r) => (
              <button key={r.id} role="listitem" className={`ib-row${r.unread ? " unread" : ""}`} aria-current={r.id === selected} onClick={() => select(r.id)}>
                <span className="ib-av"><span className="ib-avatar wa-av">{initials(r.name)}</span></span>
                <span className="ib-main">
                  <span className="ib-l1"><b>{who(r)}</b><time>{when(r.last_message_at)}</time></span>
                  <span className="ib-l2">{r.property ?? (r.name ? r.phone : "Home not set")}</span>
                  <span className="ib-l3">{r.last_incoming === false ? "You: " : ""}{r.last_preview ?? ""}</span>
                </span>
                {r.unread && <span className="ib-dot" aria-label="Unread" />}
              </button>
            ))}
          </div>
        )}
      </aside>
      <section className="ib-detail">
        {starting ? <NewChat onClose={() => setStarting(false)} onStarted={(id) => { load(); select(id); }} />
          : selected ? <Conversation key={selected} id={selected} me={me} onClose={() => select(null)} onChange={load} />
          : <div className="ib-none"><span className="ios-icon wa-big" aria-hidden="true">✆</span>
            <b>Your WhatsApp guest messages</b><span className="muted small">Pick a conversation, or start a new chat. Replies go from your business number, {data?.number}.</span></div>}
      </section>
    </div>
  );
}

/** Pick an approved template and fill in its blanks. WhatsApp requires one to start a chat, or after 24 hours of silence. */
function TemplatePicker({ onSend, busy, intro }: { onSend: (sid: string, vars: Record<string, string>) => Promise<void>; busy: boolean; intro: string }) {
  const [list, setList] = useState<Template[] | null>(null);
  const [err, setErr] = useState("");
  const [sid, setSid] = useState("");
  const [vars, setVars] = useState<Record<string, string>>({});
  const load = (fresh = false) => api<{ templates: Template[] }>(`/api/whatsapp/templates${fresh ? "?fresh=1" : ""}`).then((d) => { setList(d.templates); if (!sid && d.templates[0]) setSid(d.templates[0].sid); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const tpl = list?.find((t) => t.sid === sid);
  const preview = tpl?.body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k) => vars[k]?.trim() || `{{${k}}}`);
  if (err) return <p className="callout small">{err}</p>;
  if (!list) return <p className="muted small">Loading your templates…</p>;
  if (!list.length) return (
    <div className="wa-tpl">
      <p className="small">{intro}</p>
      <p className="callout small">You don&apos;t have any approved WhatsApp templates yet. Create one in Twilio → <b>Messaging → Content Template Builder</b> and submit it for WhatsApp approval (usually minutes to a day). <button className="ap-link" onClick={() => load(true)}>Check again</button></p>
    </div>
  );
  return (
    <div className="wa-tpl">
      <p className="small">{intro}</p>
      <div className="field"><label htmlFor="wa-tpl">Template</label>
        <select id="wa-tpl" value={sid} onChange={(e) => { setSid(e.target.value); setVars({}); }}>{list.map((t) => <option key={t.sid} value={t.sid}>{t.name}</option>)}</select></div>
      {tpl?.variables.map((k) => <div key={k} className="field"><label htmlFor={`wa-v-${k}`}>Fill in {`{{${k}}}`}</label><input id={`wa-v-${k}`} value={vars[k] ?? ""} onChange={(e) => setVars({ ...vars, [k]: e.target.value })} /></div>)}
      {preview && <div className="bub me wa-preview">{preview}</div>}
      <button className="btn primary small" disabled={busy || !tpl || tpl.variables.some((k) => !vars[k]?.trim())} onClick={() => onSend(sid, vars)}>{busy ? "Sending…" : "Send template"}</button>
    </div>
  );
}

function NewChat({ onClose, onStarted }: { onClose: () => void; onStarted: (id: string) => void }) {
  const [phone, setPhone] = useState(""), [name, setName] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function send(template: string, vars: Record<string, string>) {
    setBusy(true); setErr("");
    try { const r = await api<{ id: string }>("/api/whatsapp", { body: { phone, name, template, vars } }); onStarted(r.id); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="ib-job">
      <header className="ib-bar"><button className="ib-back" onClick={onClose} aria-label="Back">‹ WhatsApp</button><div className="grow"><h2>New WhatsApp chat</h2></div></header>
      <div className="wa-newchat">
        <div className="field"><label htmlFor="wa-to">Guest&apos;s mobile number</label><input id="wa-to" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+44 7700 900123" /></div>
        <div className="field"><label htmlFor="wa-nm">Name (optional)</label><input id="wa-nm" value={name} onChange={(e) => setName(e.target.value)} placeholder="Guest's name" /></div>
        <TemplatePicker busy={busy} onSend={send} intro="WhatsApp only lets businesses start a chat with an approved template. Once the guest replies, you can write freely for 24 hours." />
        {err && <p className="callout small">{err}</p>}
      </div>
    </div>
  );
}

function Conversation({ id, me, onClose, onChange }: { id: string; me: Me; onClose: () => void; onChange: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState(false);
  const [homes, setHomes] = useState<{ id: string; name: string }[] | null>(null);
  const chat = useRef<HTMLDivElement>(null);
  const seen = useRef(0);
  const draftKey = `th_wa_draft_${id}`;
  const load = useCallback(async () => { try { setD(await api<Detail>(`/api/whatsapp/${id}`)); setErr(""); } catch (e) { setErr((e as Error).message); } }, [id]);
  useEffect(() => { load().then(onChange); try { setText(localStorage.getItem(draftKey) ?? ""); } catch {} }, [load, draftKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => poll(() => load(), 6000), [load]);
  useEffect(() => { try { if (text) localStorage.setItem(draftKey, text); else localStorage.removeItem(draftKey); } catch {} }, [text, draftKey]);
  useEffect(() => {
    const n = d?.messages.length ?? 0;
    if (n !== seen.current) { seen.current = n; const go = () => { const el = chat.current; if (!el) return; if (el.scrollHeight > el.clientHeight + 2) el.scrollTo({ top: el.scrollHeight }); else el.lastElementChild?.scrollIntoView({ block: "center" }); }; requestAnimationFrame(go); setTimeout(go, 250); }
  }, [d]);
  useEffect(() => { if (info && !homes) api<{ properties: { id: string; name: string }[] }>("/api/staff/properties").then((r) => setHomes(r.properties)).catch(() => setHomes([])); }, [info, homes]);

  async function send() {
    const body = text.trim(); if (!body || busy) return;
    setBusy(true); setErr("");
    try { await api(`/api/whatsapp/${id}/messages`, { body: { text: body } }); setText(""); await load(); onChange(); } catch (e) { setErr((e as Error).message); await load(); } finally { setBusy(false); }
  }
  async function sendTpl(template: string, vars: Record<string, string>) {
    setBusy(true); setErr("");
    try { await api(`/api/whatsapp/${id}/messages`, { body: { template, vars } }); await load(); onChange(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function patch(body: Record<string, unknown>) { try { await api(`/api/whatsapp/${id}`, { method: "PATCH", body }); onChange(); if (body.unread) onClose(); else load(); } catch (e) { setErr((e as Error).message); } }

  if (!d) return <div className="ib-none">{err ? <p className="callout">{err}</p> : <span className="spin" />}</div>;
  const t = d.thread;
  const left = t.closesAt ? Math.max(0, new Date(t.closesAt).getTime() - Date.now()) : 0;
  const hoursLeft = Math.floor(left / 3600000);
  let lastDay = "";
  return (
    <div className="ib-job">
      <header className="ib-bar">
        <button className="ib-back" onClick={onClose} aria-label="Back to WhatsApp">‹ WhatsApp</button>
        <span className="ib-avatar wa-av">{initials(t.name)}</span>
        <div className="grow" style={{ minWidth: 0 }}>
          <h2>{who(t)}</h2>
          <span className="muted small">{d.property?.name ?? "Home not set"} · <span className="wa-tag">WhatsApp</span>{t.name ? ` · ${t.phone}` : ""}</span>
        </div>
        <button className="ib-info-btn" aria-pressed={info} onClick={() => setInfo(!info)}>Details</button>
      </header>
      <div className={`ib-body${info ? " show-info" : ""}`}>
        <div className="ib-convo">
          <div className="ib-chat" ref={chat} aria-live="polite">
            {d.messages.length === 0 && <div className="ib-day">No messages yet.</div>}
            {d.messages.map((m) => {
              const dl = new Date(m.sent_at).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
              const head = dl !== lastDay ? (lastDay = dl) : null;
              const time = new Date(m.sent_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
              return (
                <div key={m.id} className="ux-msg">
                  {head && <div className="ib-day">{head}</div>}
                  <div className={`bub ${m.incoming ? "them" : "me"}${m.status === "failed" || m.status === "undelivered" ? " wa-failed" : ""}`}>
                    {!m.incoming && m.sender && <div className="who" style={{ color: "rgb(255 255 255 / .75)" }}>{m.sender === me.name ? "You" : m.sender}{m.template ? " · template" : ""}</div>}
                    {m.media.length > 0 && <div className="ib-photos in">{m.media.map((a, i) => a.type.startsWith("image/")
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <a key={i} href={a.url} target="_blank" rel="noreferrer"><img src={a.url} alt={`Photo ${i + 1} from ${who(t)}`} /></a>
                      : a.type.startsWith("video/") ? <video key={i} src={a.url} controls preload="metadata" className="wa-video" />
                      : a.type.startsWith("audio/") ? <audio key={i} src={a.url} controls className="wa-audio" />
                      : <a key={i} href={a.url} target="_blank" rel="noreferrer" className="ux-file">📎 Open file</a>)}</div>}
                    {m.body}
                    <time>{time}{!m.incoming && m.status ? <span className={`wa-tick${m.status === "read" ? " read" : ""}`} title={m.status}> {TICKS[m.status] ?? ""}</span> : null}</time>
                    {m.error && <span className="wa-err">{m.error}</span>}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="ib-compose">
            {err && <p className="callout small">{err}</p>}
            {t.open ? <>
              <div className="ib-input">
                <textarea aria-label={`Reply to ${who(t)} on WhatsApp`} placeholder="Reply on WhatsApp…" value={text} rows={1}
                  onChange={(e) => { setText(e.target.value); e.target.style.height = "38px"; e.target.style.height = Math.min(160, e.target.scrollHeight) + "px"; }}
                  onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } }} />
                <button className="ib-send wa-send" aria-label="Send" disabled={busy || !text.trim()} onClick={send}>
                  {busy ? <span className="spin" /> : <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>}
                </button>
              </div>
              <span className="muted small ux-hint">Sent from your WhatsApp business number. {hoursLeft < 4 ? `You can reply freely for ${hoursLeft < 1 ? "less than an hour" : `${hoursLeft} more hour${hoursLeft === 1 ? "" : "s"}`}. ` : ""}Ctrl/⌘ + Enter to send.</span>
            </> : <TemplatePicker busy={busy} onSend={sendTpl} intro={t.closesAt ? "It's been more than 24 hours since this guest last wrote, so WhatsApp only allows an approved template. Once they reply, you can write freely again." : "This guest hasn't replied yet. Until they do, WhatsApp only allows approved templates. Once they reply, you can write freely for 24 hours."} />}
          </div>
        </div>
        <aside className="ib-info">
          <div className="ios-group"><div className="ios-cell guest"><span className="ib-avatar big wa-av">{initials(t.name)}</span><span className="grow"><b>{who(t)}</b><span className="muted small">WhatsApp guest</span></span></div></div>
          <div className="ios-group">
            <div className="ios-cell"><span className="k">WhatsApp</span><a className="v" href={`tel:${t.phone}`}>{t.phone}</a></div>
            <div className="ios-cell"><label className="k" htmlFor="wa-home">Home</label>
              <select id="wa-home" className="v" value={t.property_id ?? ""} onChange={(e) => patch({ propertyId: e.target.value || null })}>
                <option value="">Not set</option>
                {d.property && !homes?.some((h) => h.id === d.property!.id) && <option value={d.property.id}>{d.property.name}</option>}
                {homes?.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select></div>
          </div>
          {d.issues.length > 0 && <div className="ios-group">
            <div className="ios-cell"><b>Open maintenance at this home</b></div>
            {d.issues.map((i) => <Link key={i.id} className="ios-cell link" href={`/staff?issue=${i.id}`}>MX-{String(i.ref).padStart(4, "0")} · {i.title}</Link>)}
          </div>}
          <div className="ios-group">
            <button className="ios-cell link" onClick={() => patch({ unread: true })}>Mark as unread</button>
            <button className="ios-cell link" onClick={() => patch({ archived: !t.archived })}>{t.archived ? "Move back to inbox" : "Archive"}</button>
          </div>
          <p className="muted small">Archiving only hides it in TrustiHost. The guest&apos;s WhatsApp is unchanged.</p>
        </aside>
      </div>
    </div>
  );
}
