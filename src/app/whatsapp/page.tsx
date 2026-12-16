"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import StaffGate, { type Me } from "@/components/StaffGate";
import WhatsAppConnect from "@/components/WhatsAppConnect";
import { api, poll, shrinkPhoto } from "@/components/client";
import { upload, uploadPresigned } from "@vercel/blob/client";

type Thread = { id: string; phone: string; name: string; picture: string | null; property: string | null; last_message_at: string; last_preview: string | null; last_incoming: boolean | null; unread: boolean; archived: boolean; open: boolean };
type List = { number: string; threads: Thread[]; unread: number };
type Msg = { id: string; incoming: boolean; body: string; media: { type: string; url: string; file?: boolean }[]; status: string | null; error: string | null; sender: string | null; template: string | null; sent_at: string };
type Detail = {
  thread: { id: string; phone: string; name: string; bookingName: string | null; picture: string | null; ownPhoto: boolean; property_id: string | null; archived: boolean; open: boolean; closesAt: string | null };
  messages: Msg[]; property: { id: string; name: string; city: string } | null; issues: { id: string; ref: number; title: string }[];
  videos: { access: "public" | "private"; mode: "token" | "presigned" } | null;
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
/** A person's picture, or their initials when there isn't one (or it won't load). */
function Face({ name, picture, size = "", team = false }: { name: string; picture?: string | null; size?: "" | "big" | "small"; team?: boolean }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [picture]);
  const cls = `ib-avatar${size ? ` ${size}` : ""}${team ? " wa-team" : " wa-av"}`;
  // eslint-disable-next-line @next/next/no-img-element
  if (picture && !broken) return <img className={`${cls} wa-pic`} src={picture} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  return <span className={cls} style={team ? { background: hue(name) } : undefined} aria-hidden="true">{initials(name)}</span>;
}
/** Each team member keeps the same colour. */
function hue(name: string) { let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 45% 42%)`; }
const firstName = (n: string) => n.trim().split(/\s+/)[0] || n;

type Pick = { key: string; file: File; kind: "photo" | "video"; preview: string };
const VIDEO_OK = ["video/mp4", "video/quicktime", "video/3gpp", "video/x-m4v"];
const MB = 1024 * 1024;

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
      {me.is_admin ? <WhatsAppConnect onChange={onDone} /> : <p className="callout">Ask an admin on your account to connect your WhatsApp number in Integrations.</p>}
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
                <span className="ib-av"><Face name={r.name} picture={r.picture} /></span>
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
        <div className="field"><label htmlFor="wa-to">Guest&apos;s mobile number</label><input id="wa-to" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07700 900123" /></div>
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
  const [picks, setPicks] = useState<Pick[]>([]);
  const [progress, setProgress] = useState("");
  const [nameEdit, setNameEdit] = useState<string | null>(null);
  const filePick = useRef<HTMLInputElement>(null);
  const facePick = useRef<HTMLInputElement>(null);
  useEffect(() => () => picks.forEach((p) => URL.revokeObjectURL(p.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const draftKey = `th_wa_draft_${id}`;
  const load = useCallback(async () => { try { setD(await api<Detail>(`/api/whatsapp/${id}`)); setErr(""); } catch (e) { setErr((e as Error).message); } }, [id]);
  useEffect(() => { load().then(onChange); try { setText(localStorage.getItem(draftKey) ?? ""); } catch {} }, [load, draftKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => poll(() => load(), 6000), [load]);
  useEffect(() => { try { if (text) localStorage.setItem(draftKey, text); else localStorage.removeItem(draftKey); } catch {} }, [text, draftKey]);
  useEffect(() => {
    const n = d?.messages.length ?? 0;
    if (n !== seen.current) { seen.current = n; const go = () => { const el = chat.current; if (!el) return; if (el.scrollHeight > el.clientHeight + 2) el.scrollTo({ top: el.scrollHeight }); else (el.parentElement?.querySelector(".ib-compose") ?? el.lastElementChild)?.scrollIntoView({ block: "end" }); }; requestAnimationFrame(go); setTimeout(go, 250); }
  }, [d]);
  useEffect(() => { if (info && !homes) api<{ properties: { id: string; name: string }[] }>("/api/staff/properties").then((r) => setHomes(r.properties)).catch(() => setHomes([])); }, [info, homes]);

  function choose(list: FileList | null) {
    setErr("");
    const add: Pick[] = [];
    for (const f of Array.from(list ?? [])) {
      const kind = f.type.startsWith("video/") ? "video" : f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name) ? "photo" : null;
      if (!kind) { setErr(`${f.name} isn't a photo or video.`); continue; }
      if (kind === "video" && !VIDEO_OK.includes(f.type)) { setErr("WhatsApp can only send MP4 videos (the kind iPhones and most phones record)."); continue; }
      if (kind === "video" && f.size > 16 * MB) { setErr(`That video is ${Math.round(f.size / MB)} MB. WhatsApp allows up to 16 MB, about a minute of video. Try a shorter clip.`); continue; }
      if (kind === "video" && f.size > 4 * MB && !d?.videos) { setErr("Videos over 4 MB need video storage switched on (ask whoever manages your TrustiHost set-up). Try a shorter clip."); continue; }
      add.push({ key: `${f.name}-${f.size}-${Math.random()}`, file: f, kind, preview: URL.createObjectURL(f) });
    }
    setPicks((p) => [...p, ...add].slice(0, 10));
  }
  function unpick(key: string) { setPicks((p) => { const x = p.find((y) => y.key === key); if (x) URL.revokeObjectURL(x.preview); return p.filter((y) => y.key !== key); }); }

  /** Gets one photo or video onto the server, ready for WhatsApp to collect. */
  async function prepare(p: Pick, n: number, of: number): Promise<string> {
    const label = of > 1 ? ` ${n} of ${of}` : "";
    if (p.kind === "photo") {
      setProgress(`Preparing photo${label}…`);
      const f = new FormData(); f.append("file", await shrinkPhoto(p.file, 1600, 0.85), "photo.jpg");
      return (await api<{ id: string }>(`/api/whatsapp/${id}/upload`, { form: f })).id;
    }
    if (p.file.size <= 4 * MB || !d?.videos) {
      setProgress(`Uploading video${label}…`);
      const f = new FormData(); f.append("file", p.file, p.file.name || "video.mp4");
      return (await api<{ id: string }>(`/api/whatsapp/${id}/upload`, { form: f })).id;
    }
    const ext = (p.file.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "mp4";
    const opts = {
      access: d.videos.access, handleUploadUrl: "/api/uploads/wa-video", clientPayload: JSON.stringify({ threadId: id }),
      onUploadProgress: ({ percentage }: { percentage: number }) => setProgress(`Uploading video${label}… ${Math.round(percentage)}%`),
    };
    const path = `whatsapp/${id}/video.${ext}`;
    const blob = d.videos.mode === "presigned" ? await uploadPresigned(path, p.file, opts) : await upload(path, p.file, opts);
    return (await api<{ id: string }>(`/api/whatsapp/${id}/upload`, { body: { url: blob.url, pathname: blob.pathname } })).id;
  }

  async function send() {
    const body = text.trim(); if ((!body && !picks.length) || busy) return;
    setBusy(true); setErr("");
    try {
      if (picks.length) {
        const files: string[] = [];
        for (const [i, p] of picks.entries()) files.push(await prepare(p, i + 1, picks.length));
        setProgress(picks.length > 1 ? `Sending ${picks.length} on WhatsApp…` : "Sending on WhatsApp…");
        await api(`/api/whatsapp/${id}/messages`, { body: { files, text: body } });
        picks.forEach((p) => URL.revokeObjectURL(p.preview)); setPicks([]);
      } else await api(`/api/whatsapp/${id}/messages`, { body: { text: body } });
      setText(""); await load(); onChange();
    } catch (e) { setErr((e as Error).message); await load(); } finally { setBusy(false); setProgress(""); }
  }
  async function setFace(file: File | null) {
    setErr("");
    try {
      if (file) { const f = new FormData(); f.append("photo", await shrinkPhoto(file, 480, 0.85), "photo.jpg"); await api(`/api/whatsapp/${id}/photo`, { form: f }); }
      else await api(`/api/whatsapp/${id}/photo`, { method: "DELETE" });
      await load(); onChange();
    } catch (e) { setErr((e as Error).message); }
  }
  async function saveName() {
    if (nameEdit === null) return;
    const v = nameEdit.trim(); setNameEdit(null);
    if (v !== d?.thread.name) await patch({ name: v });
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
        <Face name={t.name} picture={t.picture} />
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
            {d.messages.map((m, i) => {
              const dl = new Date(m.sent_at).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
              const head = dl !== lastDay ? (lastDay = dl) : null;
              const time = new Date(m.sent_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
              // A picture and name start each run of messages from the same person.
              const prev = i > 0 ? d.messages[i - 1] : null;
              const by = m.incoming ? "guest" : m.sender ?? "";
              const first = !!head || !prev || (prev.incoming ? "guest" : prev.sender ?? "") !== by;
              const name = m.incoming ? who(t) : !m.sender ? "Your team" : m.sender === me.name ? "You" : m.sender;
              return (
                <div key={m.id} className="ux-msg">
                  {head && <div className="ib-day">{head}</div>}
                  <div className={`wa-line ${m.incoming ? "them" : "me"}${first ? " first" : ""}`}>
                  {m.incoming ? (first ? <Face name={t.name || t.phone} picture={t.picture} size="small" /> : <span className="wa-gap" />) : null}
                  <div className="wa-col">
                  {first && <span className="wa-name">{name}{!m.incoming && m.template ? " · template" : ""}</span>}
                  <div className={`bub ${m.incoming ? "them" : "me"}${m.status === "failed" || m.status === "undelivered" ? " wa-failed" : ""}`}>
                    {m.media.length > 0 && <div className="ib-photos in">{m.media.map((a, k) => a.type.startsWith("image/")
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <a key={k} href={a.url} target="_blank" rel="noreferrer"><img src={a.url} alt={`Photo ${k + 1} from ${m.incoming ? who(t) : name}`} /></a>
                      : a.type.startsWith("video/") ? <video key={k} src={`${a.url}#t=0.1`} controls playsInline preload="metadata" className="wa-video" />
                      : a.type.startsWith("audio/") ? <audio key={k} src={a.url} controls className="wa-audio" />
                      : <a key={k} href={a.url} target="_blank" rel="noreferrer" className="ux-file">📎 Open file</a>)}</div>}
                    {m.body}
                    <time>{time}{!m.incoming && m.status ? <span className={`wa-tick${m.status === "read" ? " read" : ""}`} title={m.status}> {TICKS[m.status] ?? ""}</span> : null}</time>
                    {m.error && <span className="wa-err">{m.error}</span>}
                  </div>
                  </div>
                  {!m.incoming ? (first ? <Face name={m.sender || "Team"} size="small" team /> : <span className="wa-gap" />) : null}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="ib-compose">
            {err && <p className="callout small">{err}</p>}
            {t.open ? <>
              {picks.length > 0 && <div className="wa-tray" aria-label="Photos and videos to send">
                {picks.map((p) => <span key={p.key} className="wa-thumb">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {p.kind === "photo" ? <img src={p.preview} alt="" /> : <video src={`${p.preview}#t=0.1`} muted playsInline preload="metadata" />}
                  {p.kind === "video" && <span className="wa-thumb-tag">▶ {Math.max(1, Math.round(p.file.size / MB))} MB</span>}
                  <button type="button" aria-label="Remove" disabled={busy} onClick={() => unpick(p.key)}>✕</button>
                </span>)}
              </div>}
              {progress && <span className="muted small">{progress}</span>}
              <div className="ib-input">
                <button type="button" className="wa-attach" aria-label="Add photos or videos" title="Add photos or videos" disabled={busy || picks.length >= 10} onClick={() => filePick.current?.click()}>
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="15" rx="3" /><circle cx="9" cy="11" r="2" /><path d="m21 16-5-5-8 8" /></svg>
                </button>
                <input ref={filePick} type="file" accept="image/*,video/mp4,video/quicktime,video/3gpp" multiple hidden onChange={(e) => { choose(e.target.files); e.target.value = ""; }} />
                <textarea aria-label={`Reply to ${who(t)} on WhatsApp`} placeholder={picks.length ? "Add a caption (optional)…" : "Reply on WhatsApp…"} value={text} rows={1}
                  onChange={(e) => { setText(e.target.value); e.target.style.height = "38px"; e.target.style.height = Math.min(160, e.target.scrollHeight) + "px"; }}
                  onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } }} />
                <button className="ib-send wa-send" aria-label="Send" disabled={busy || (!text.trim() && !picks.length)} onClick={send}>
                  {busy ? <span className="spin" /> : <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>}
                </button>
              </div>
              <span className="muted small ux-hint">Sent from your WhatsApp business number. {hoursLeft < 4 ? `You can reply freely for ${hoursLeft < 1 ? "less than an hour" : `${hoursLeft} more hour${hoursLeft === 1 ? "" : "s"}`}. ` : ""}Ctrl/⌘ + Enter to send.</span>
            </> : <TemplatePicker busy={busy} onSend={sendTpl} intro={t.closesAt ? "It's been more than 24 hours since this guest last wrote, so WhatsApp only allows an approved template. Once they reply, you can write freely again." : "This guest hasn't replied yet. Until they do, WhatsApp only allows approved templates. Once they reply, you can write freely for 24 hours."} />}
          </div>
        </div>
        <aside className="ib-info">
          <div className="ios-group">
            <div className="ios-cell guest">
              <button type="button" className="wa-face-btn" onClick={() => facePick.current?.click()} aria-label={t.picture ? "Change picture" : "Add a picture"}><Face name={t.name || t.phone} picture={t.picture} size="big" /><span className="wa-face-cam" aria-hidden="true">📷</span></button>
              <input ref={facePick} type="file" accept="image/*" hidden onChange={(e) => { setFace(e.target.files?.[0] ?? null); e.target.value = ""; }} />
              <span className="grow">
                {nameEdit === null
                  ? <><b>{who(t)}</b><button type="button" className="ap-link small" onClick={() => setNameEdit(t.name)}>{t.name ? "Edit name" : "Add name"}</button></>
                  : <input className="wa-name-in" aria-label="Guest's name" autoFocus value={nameEdit} maxLength={120} placeholder="Guest's name" onChange={(e) => setNameEdit(e.target.value)} onBlur={saveName} onKeyDown={(e) => { if (e.key === "Enter") saveName(); if (e.key === "Escape") setNameEdit(null); }} />}
                <span className="muted small">{t.ownPhoto ? "Picture added by your team" : t.picture ? "Picture from their booking" : "WhatsApp doesn't share guests' profile pictures. Tap the circle to add one."}</span>
                {t.ownPhoto && <button type="button" className="ap-link small" onClick={() => setFace(null)}>Remove picture</button>}
              </span>
            </div>
          </div>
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
