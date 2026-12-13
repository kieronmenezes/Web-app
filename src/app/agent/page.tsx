"use client";
import { confirmBox } from "@/lib/dialog";
import { useCallback, useEffect, useMemo, useState } from "react";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";

type L = { id: string; name: string; connected: boolean; suggested_at: string | null; applied_at: string | null };
type Photo = { id: string; url: string; caption: string; sortOrder: number | null; roomId: string | null };
type Note = { room: string; score: number; caption: string; issue: string };
type Suggest = { order: string[]; photos: Record<string, Note>; summary: string; at: string; applied_at?: string | null };
type Detail = { photos: Photo[]; rooms: { id: string; name: string }[]; suggestion: Suggest | null };

const ago = (iso: string) => { const m = Math.round((Date.now() - +new Date(iso)) / 60000); return m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} days ago`; };

export default function AgentPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide ios ag-page">
    {me.is_admin ? <Portal /> : <section className="ios-card"><h1>Trusti Agent</h1><p className="muted">Only admins can use Trusti Agent, because it changes your listings on Airbnb.</p></section>}
  </div></main>}</StaffGate>;
}

function Portal() {
  const [d, setD] = useState<{ listings: L[]; ai: boolean } | null>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState("");
  const load = useCallback(() => api<{ listings: L[]; ai: boolean }>("/api/agent/photos").then(setD).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const connected = d?.listings.filter((l) => l.connected) ?? [];
  const cur = connected.find((l) => l.id === sel) ?? null;

  return (
    <div className="col" style={{ gap: 14 }}>
      <header className="ag-hero">
        <span className="ag-bot" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="7" width="14" height="11" rx="3" /><path d="M12 7V4M9.5 12h.01M14.5 12h.01M9.5 15h5M3 11v3M21 11v3" /></svg>
        </span>
        <div className="grow"><h1>Trusti Agent</h1><p>AI agents that do your listing admin for you. You check their work, then send it with one tap.</p></div>
      </header>

      <section className="ag-agents">
        <div className="ag-agent on">
          <b>📸 Photo Agent</b>
          <span className="muted small">Looks at every photo, picks the cover, puts the rest in the order guests want to see, writes captions and moves weak or duplicate shots to the back. Then sends it to Airbnb.</span>
        </div>
      </section>

      {err && <p className="callout">{err}</p>}
      {d && !d.ai && <p className="callout">The AI isn&apos;t set up on this site yet. Add ANTHROPIC_API_KEY in Vercel.</p>}
      {!d ? <p className="muted">Loading…</p> : connected.length === 0 ? (
        <section className="ios-card"><b>No listings connected to Airbnb yet</b><p className="muted small">Connect Airbnb in Integrations → Booking sites, then come back.</p></section>
      ) : !cur ? (
        <section className="col" style={{ gap: 8 }}>
          <h2 className="ag-h">Choose a listing</h2>
          <div className="ios-group">
            {connected.map((l) => (
              <button key={l.id} className="ag-row" onClick={() => setSel(l.id)}>
                <span className="grow"><b>{l.name}</b><span className="muted small">{l.applied_at ? `Photos sent to Airbnb ${ago(l.applied_at)}` : l.suggested_at ? `Suggestion ready from ${ago(l.suggested_at)}` : "Not checked yet"}</span></span>
                <span className="ag-chev" aria-hidden="true">›</span>
              </button>
            ))}
          </div>
        </section>
      ) : <PhotoAgent l={cur} onBack={() => { setSel(""); load(); }} />}
    </div>
  );
}

function PhotoAgent({ l, onBack }: { l: L; onBack: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState(""), [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [order, setOrder] = useState<string[]>([]);
  const [caps, setCaps] = useState<Record<string, string>>({});
  const [sendCaps, setSendCaps] = useState(true);
  const [drag, setDrag] = useState<string | null>(null);
  const [view, setView] = useState<"new" | "now">("new");

  const load = useCallback(() => api<Detail>(`/api/agent/photos/${l.id}`).then((r) => {
    setD(r); setErr("");
    const ids = new Set(r.photos.map((p) => p.id));
    const s = r.suggestion && !r.suggestion.applied_at ? r.suggestion : null;
    setOrder(s ? [...s.order.filter((id) => ids.has(id)), ...r.photos.map((p) => p.id).filter((id) => !s.order.includes(id))] : r.photos.map((p) => p.id));
    setCaps(Object.fromEntries(r.photos.map((p) => [p.id, s?.photos[p.id]?.caption ?? p.caption])));
    setView(s ? "new" : "now");
  }).catch((e) => setErr(e.message)), [l.id]);
  useEffect(() => { load(); }, [load]);

  const byId = useMemo(() => new Map((d?.photos ?? []).map((p) => [p.id, p])), [d]);
  const sug = d?.suggestion ?? null;
  const notes = sug?.photos ?? {};
  const current = (d?.photos ?? []).map((p) => p.id);
  const changed = order.join() !== current.join();
  const capChanges = (d?.photos ?? []).filter((p) => (caps[p.id] ?? "").trim() !== p.caption.trim()).length;

  async function run() {
    setBusy("run"); setErr(""); setMsg("");
    try { await api(`/api/agent/photos/${l.id}/suggest`, { method: "POST" }); await load(); setMsg("The Photo Agent has a new order ready. Check it, then send it to Airbnb."); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  async function send() {
    if (!(await confirmBox(`Send this photo order${sendCaps && capChanges ? ` and ${capChanges} caption${capChanges === 1 ? "" : "s"}` : ""} to Airbnb for ${l.name}?\n\nNo photos are deleted.`))) return;
    setBusy("send"); setErr(""); setMsg("");
    try {
      const r = await api<{ ordered: number; captions: number }>(`/api/agent/photos/${l.id}/apply`, { body: { order, captions: sendCaps ? caps : {} } });
      setMsg(`Done: ${r.ordered} photos reordered on Airbnb${r.captions ? ` and ${r.captions} caption${r.captions === 1 ? "" : "s"} updated` : ""}. Airbnb can take a few minutes to show it.`);
      await load();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  const move = (id: string, to: number) => setOrder((o) => { const a = o.filter((x) => x !== id); a.splice(Math.max(0, Math.min(a.length, to)), 0, id); return a; });
  const shown = view === "now" ? current : order;

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="ag-top">
        <button className="ap-link" onClick={onBack}>‹ All listings</button>
        <h2 className="ag-h grow">{l.name}</h2>
      </div>

      <section className="ios-card ag-panel">
        <div className="ag-panel-row">
          <div className="grow">
            <b>{sug ? (sug.applied_at ? "Sent to Airbnb" : "Suggestion ready") : "Let the agent look at your photos"}</b>
            <span className="muted small">{sug ? `${sug.applied_at ? `Sent ${ago(sug.applied_at)}` : `Made ${ago(sug.at)}`}. ` : ""}{d ? `${d.photos.length} photos on Airbnb.` : ""}</span>
          </div>
          <button className={`btn ${sug && !sug.applied_at ? "" : "primary"}`} disabled={!!busy || !d} onClick={run}>{busy === "run" ? "Looking at your photos…" : sug ? "Ask again" : "Ask the Photo Agent"}</button>
        </div>
        {busy === "run" && <p className="muted small">This takes up to a minute: the agent looks at every photo.</p>}
        {sug?.summary && <p className="ag-summary">{sug.summary}</p>}
        {msg && <p className="callout small ok">{msg}</p>}
        {err && <p className="callout small">{err}</p>}
      </section>

      {!d ? <p className="muted">Loading photos from Airbnb…</p> : <>
        <div className="ag-bar">
          <div className="ib-filters" role="group" aria-label="Show">
            <button aria-pressed={view === "new"} onClick={() => setView("new")}>{sug && !sug.applied_at ? "New order" : "Your order"}</button>
            <button aria-pressed={view === "now"} onClick={() => setView("now")}>On Airbnb now</button>
          </div>
          {view === "new" && changed && <button className="ap-link small" onClick={() => setOrder(current)}>Undo changes</button>}
        </div>
        {view === "new" && <p className="muted small">Drag photos to change the order, or use the arrows. The first photo is the cover guests see in search.</p>}

        <div className="ag-grid">
          {shown.map((id, i) => {
            const p = byId.get(id); if (!p) return null;
            const n = notes[id];
            const was = current.indexOf(id);
            return (
              <div key={id} className={`ag-ph${i === 0 ? " cover" : ""}${n?.issue ? " weak" : ""}${drag === id ? " dragging" : ""}`}
                draggable={view === "new"} onDragStart={() => setDrag(id)} onDragEnd={() => setDrag(null)}
                onDragOver={(e) => { if (view === "new" && drag && drag !== id) { e.preventDefault(); } }}
                onDrop={(e) => { e.preventDefault(); if (drag) move(drag, i); setDrag(null); }}>
                <div className="ag-img">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={caps[id] || n?.room || `Photo ${i + 1}`} loading="lazy" draggable={false} />
                  <span className="ag-num">{i === 0 ? "Cover" : i + 1}</span>
                  {view === "new" && was !== i && <span className="ag-was">was {was === 0 ? "cover" : was + 1}</span>}
                  {n && <span className={`ag-score s${n.score >= 8 ? "hi" : n.score >= 5 ? "mid" : "lo"}`} title="How well it sells the stay">{n.score}/10</span>}
                </div>
                <div className="ag-meta">
                  {n?.room && <b className="small">{n.room}</b>}
                  {n?.issue && <span className="ag-issue small">⚠ {n.issue}</span>}
                  {view === "new" ? <textarea rows={2} maxLength={500} value={caps[id] ?? ""} placeholder="Caption" onChange={(e) => setCaps({ ...caps, [id]: e.target.value })} />
                    : <span className="muted small">{p.caption || "No caption"}</span>}
                  {view === "new" && <div className="ag-move">
                    <button aria-label="Make cover" title="Make cover" disabled={i === 0} onClick={() => move(id, 0)}>★</button>
                    <button aria-label="Move earlier" disabled={i === 0} onClick={() => move(id, i - 1)}>‹</button>
                    <button aria-label="Move later" disabled={i === shown.length - 1} onClick={() => move(id, i + 1)}>›</button>
                    <button aria-label="Move to end" title="Move to end" disabled={i === shown.length - 1} onClick={() => move(id, shown.length)}>⤓</button>
                  </div>}
                </div>
              </div>
            );
          })}
        </div>

        {view === "new" && (changed || capChanges > 0) && (
          <div className="ag-send" role="region" aria-label="Unsent changes">
            <span className="ag-send-text"><b>{changed ? "New photo order not sent yet" : "Caption changes not sent yet"}</b>
              <small>{[changed && "Order and cover", capChanges > 0 && `${capChanges} caption${capChanges === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}. Nothing is deleted.</small></span>
            {capChanges > 0 && <label className="ag-send-check"><input type="checkbox" checked={sendCaps} onChange={(e) => setSendCaps(e.target.checked)} /> Captions</label>}
            <button className="btn primary small" disabled={!!busy || (!changed && !sendCaps)} onClick={send}>{busy === "send" ? "Sending…" : "Send to Airbnb"}</button>
          </div>
        )}
      </>}
    </div>
  );
}
