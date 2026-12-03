"use client";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import StaffGate, { type Me } from "@/components/StaffGate";
import { api, poll, shrinkPhoto } from "@/components/client";
import PushPrompt from "@/components/PushPrompt";

type Msg = { id: string; sender: string; from_cleaner: boolean; body: string; clean_id: string | null; clean: string | null; photo: string | null; read_at: string | null; created_at: string };
type Thread = { cleaner: { id: string; name: string; phone: string; app: boolean }; unread: number; last: { body: string; fromCleaner: boolean; at: string } | null };
type HostData = { side: "host"; threads: Thread[]; messages: Msg[] | null };
type HostThread = { as: string; host: string; unread: number; last: { body: string; fromCleaner: boolean; at: string } | null };
type CleanerData = { side: "cleaner"; host: string; me: string; messages: Msg[]; hosts: HostThread[] };

const initials = (s: string) => s.replace(/[^\p{L} ]/gu, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "•";
const when = (t: string) => {
  const d = new Date(t), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
const dayLabel = (t: string) => {
  const d = new Date(t), now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
};
const CLEANER_QUICK = ["On my way", "Arrived and starting now", "Running 15 minutes late", "All done, it's ready for guests", "We're low on supplies"];
const HOST_QUICK = ["Can you take this clean?", "Thank you!", "Guests are arriving early today", "Please call me when you can"];

export default function MessagesPage() {
  return <StaffGate>{(me) => <main className="wrap cm-page"><div className="wide ios cm"><Suspense fallback={<p className="muted">Loading…</p>}><Messages me={me} /></Suspense></div></main>}</StaffGate>;
}

function Messages({ me }: { me: Me }) {
  const router = useRouter();
  const sp = useSearchParams();
  const c = sp.get("c"), clean = sp.get("clean");
  const host = me.is_admin && !me.cleaning_only;
  const [data, setData] = useState<HostData | CleanerData | null>(null);
  const [err, setErr] = useState("");
  const openChat = sp.get("open") === "1";
  const manyHosts = useRef(false);
  const load = useCallback(async () => {
    // On a phone, a cleaner with several hosts sees the list first: don't mark that host's messages read until they open it.
    const peek = !host && manyHosts.current && !openChat && window.matchMedia("(max-width: 760px)").matches;
    try {
      const d = await api<HostData | CleanerData>(`/api/cleaning/messages${host && c ? `?c=${c}` : peek ? "?read=0" : ""}`);
      if (d.side === "cleaner") manyHosts.current = d.hosts.length > 1;
      setData(d); setErr(""); window.dispatchEvent(new Event("th:counts"));
    }
    catch (e) { setErr((e as Error).message); }
  }, [host, c, openChat]);
  useEffect(() => { load(); return poll(load, 6000); }, [load]);

  if (!data) return err ? <p className="callout">{err}</p> : <p className="muted">Loading messages…</p>;

  // A cleaner who works for several hosts: one conversation per host.
  if (data.side === "cleaner" && data.hosts.length > 1) {
    return (
      <div className={`cm-split${openChat ? " has-open" : ""}`}>
        <aside className="cm-list">
          <div className="cm-list-head"><h1>Messages</h1></div>
          {data.hosts.map((h) => (
            <button key={h.as} className={`cm-thread${h.as === data.me ? " on" : ""}${h.unread ? " unread" : ""}`}
              onClick={async () => {
                if (h.as === data.me) return router.replace("/cleaning/messages?open=1", { scroll: false });
                // Another host: move to the cleaner's login there, then reopen the page as them.
                try { await api("/api/staff/switch", { body: { id: h.as } }); window.location.assign("/cleaning/messages?open=1"); } catch (e) { setErr((e as Error).message); }
              }}>
              <span className="cm-av">{initials(h.host)}</span>
              <span className="cm-th-main"><span className="cm-th-top"><b>{h.host}</b>{h.last && <small>{when(h.last.at)}</small>}</span>
                <span className="cm-th-prev">{h.last ? `${h.last.fromCleaner ? "You: " : ""}${h.last.body}` : "No messages yet"}</span></span>
              {h.unread > 0 && <em className="cm-badge">{h.unread}</em>}
            </button>
          ))}
        </aside>
        <section className="cm-main">
          <Chat key={data.me} title={data.host} subtitle="Your host" messages={data.messages} mineIsCleaner quick={CLEANER_QUICK} clean={clean} cleanerId={me.id} onSent={load}
            back={() => router.replace("/cleaning/messages", { scroll: false })} />
        </section>
      </div>
    );
  }

  if (data.side === "cleaner") return (
    <div className="cm-solo">
      <Chat title={data.host} subtitle="Your host team" messages={data.messages} mineIsCleaner quick={CLEANER_QUICK} clean={clean} cleanerId={me.id} onSent={load} />
    </div>
  );

  const open = data.threads.find((t) => t.cleaner.id === c);
  return (<>
    <PushPrompt text="Get a pop-up as soon as a cleaner replies, even when this tab isn't open." />
    <div className={`cm-split${c ? " has-open" : ""}`}>
      <aside className="cm-list">
        <div className="cm-list-head"><h1>Messages</h1><Link href="/cleaning/team" className="cm-link">Cleaning team</Link></div>
        {data.threads.length === 0 ? (
          <div className="cm-empty"><b>No cleaners yet</b><p className="muted small">Add your cleaners in Cleaning team, then message them here.</p><Link href="/cleaning/team" className="ios-btn">Add a cleaner</Link></div>
        ) : data.threads.map((t) => (
          <button key={t.cleaner.id} className={`cm-thread${t.cleaner.id === c ? " on" : ""}${t.unread ? " unread" : ""}`} onClick={() => router.replace(`/cleaning/messages?c=${t.cleaner.id}`, { scroll: false })}>
            <span className="cm-av">{initials(t.cleaner.name)}</span>
            <span className="cm-th-main"><span className="cm-th-top"><b>{t.cleaner.name}</b>{t.last && <small>{when(t.last.at)}</small>}</span>
              <span className="cm-th-prev">{t.last ? `${t.last.fromCleaner ? "" : "You: "}${t.last.body}` : "No messages yet"}</span></span>
            {t.unread > 0 && <em className="cm-badge">{t.unread}</em>}
          </button>
        ))}
      </aside>
      <section className="cm-main">
        {open && data.messages ? (
          <Chat key={open.cleaner.id} title={open.cleaner.name} subtitle={<>{open.cleaner.app ? "Has the app" : open.cleaner.phone ? "Gets your messages by text until they install the app" : "No mobile number saved"}{open.cleaner.phone && <> · <a href={`tel:${open.cleaner.phone}`}>Call</a></>}</>}
            messages={data.messages} mineIsCleaner={false} quick={HOST_QUICK} clean={clean} cleanerId={open.cleaner.id} onSent={load}
            back={() => router.replace("/cleaning/messages", { scroll: false })} />
        ) : (
          <div className="cm-pick"><span className="cm-pick-ic" aria-hidden="true">💬</span><b>Message your cleaners</b><p className="muted">Choose someone on the left. They get your message on the TrustiHost app, or by text if they don&apos;t have it yet.</p></div>
        )}
      </section>
    </div>
  </>);
}

function Chat({ title, subtitle, messages, mineIsCleaner, quick, clean, cleanerId, onSent, back }: {
  title: string; subtitle: React.ReactNode; messages: Msg[]; mineIsCleaner: boolean; quick: string[]; clean: string | null; cleanerId: string; onSent: () => void; back?: () => void;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [about, setAbout] = useState(clean);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const count = messages.length;
  useLayoutEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [count]);
  useEffect(() => { const t = box.current; if (t) { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 140) + "px"; } }, [text]);
  const lastMine = [...messages].reverse().find((m) => m.from_cleaner === mineIsCleaner);

  async function send(body = text) {
    if (!body.trim() && !photo) return;
    setBusy(true); setErr("");
    try {
      if (photo) {
        const f = new FormData(); f.append("cleanerId", cleanerId); f.append("body", body); if (about) f.append("cleanId", about); f.append("photo", photo.blob, "photo.jpg");
        await api("/api/cleaning/messages", { form: f });
      } else await api("/api/cleaning/messages", { body: { cleanerId, body, cleanId: about } });
      setText(""); setPhoto(null); setAbout(null);
      if (clean) router.replace(mineIsCleaner ? "/cleaning/messages" : `/cleaning/messages?c=${cleanerId}`, { scroll: false });
      onSent();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  let lastDay = "";
  return (
    <div className="cm-chat">
      <header className="cm-chat-head">
        {back && <button className="cm-back" onClick={back} aria-label="All conversations">‹</button>}
        <span className="cm-av">{initials(title)}</span>
        <div className="cm-chat-who"><b>{title}</b><small className="muted">{subtitle}</small></div>
      </header>
      <div className="cm-scroll" aria-live="polite">
        {messages.length === 0 && <p className="cm-hint muted small">No messages yet. Say hello, or tap a quick reply below.</p>}
        {messages.map((m) => {
          const mine = m.from_cleaner === mineIsCleaner;
          const d = dayLabel(m.created_at); const showDay = d !== lastDay; lastDay = d;
          return (<div key={m.id} className="cm-item">
            {showDay && <p className="cm-day">{d}</p>}
            <div className={`cm-msg${mine ? " mine" : ""}`}>
              {!mine && mineIsCleaner && m.sender && <small className="cm-from">{m.sender}</small>}
              {mine && !mineIsCleaner && m.sender && <small className="cm-from">{m.sender}</small>}
              <div className="cm-bubble">
                {m.clean && m.clean_id && <Link href={`/cleaning/${m.clean_id}`} className="cm-clean">🧹 {m.clean}</Link>}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {m.photo && <a href={m.photo} target="_blank" rel="noreferrer"><img src={m.photo} alt="Photo" className="cm-photo" /></a>}
                {m.body && <p>{m.body}</p>}
              </div>
              <small className="cm-time">{when(m.created_at)}{mine && m.id === lastMine?.id && m.read_at ? " · Read" : ""}</small>
            </div>
          </div>);
        })}
        <div ref={end} />
      </div>
      <div className="cm-compose">
        {err && <p className="callout small">{err}</p>}
        {(about || photo) && <div className="cm-attach">
          {about && <span className="cm-chip">🧹 About this clean <button onClick={() => setAbout(null)} aria-label="Remove">×</button></span>}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photo && <span className="cm-chip"><img src={photo.url} alt="" />Photo <button onClick={() => setPhoto(null)} aria-label="Remove photo">×</button></span>}
        </div>}
        <div className="cm-quick">{quick.map((q) => <button key={q} disabled={busy} onClick={() => send(q)}>{q}</button>)}</div>
        <form className="cm-row" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <label className="cm-cam" aria-label="Add a photo" title="Add a photo">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" /><circle cx="12" cy="13" r="3.5" /></svg>
            <input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; const blob = await shrinkPhoto(f, 1600, 0.82).catch(() => f); setPhoto({ blob, url: URL.createObjectURL(blob) }); }} />
          </label>
          <textarea ref={box} rows={1} value={text} placeholder="Message" maxLength={2000} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !("ontouchstart" in window)) { e.preventDefault(); send(); } }} aria-label="Message" />
          <button className="cm-send" disabled={busy || (!text.trim() && !photo)} aria-label="Send">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 4.5 5 11.5l1.4 1.4 4.6-4.6V20h2V8.3l4.6 4.6 1.4-1.4z" /></svg>
          </button>
        </form>
      </div>
    </div>
  );
}
