"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";
import { confirmBox } from "@/lib/dialog";

type Kind = "message" | "dates" | "task" | "todo";
type Status = "open" | "progress" | "waiting" | "done";
type Prio = "low" | "normal" | "high" | "urgent";
type Ticket = {
  id: string; ref: number; kind: Kind; title: string; body: string; status: Status; priority: Prio; assignee: string | null; created_by: string | null;
  property_id: string | null; thread_id: string | null; due_at: string | null; waiting_since: string | null; done_at: string | null; done_note: string | null;
  created_at: string; updated_at: string; items: number; items_done: number;
};
type Person = { id: string; name: string };
type Resp = { tickets: Ticket[]; team: Person[]; me: { id: string; admin: boolean }; replyMinutes: number };
type Detail = { items: { id: string; text: string; done: boolean }[]; notes: { id: string; tech_id: string | null; who: string; body: string; system: boolean; created_at: string }[] };
type View = "open" | "mine" | "unassigned" | "overdue" | "message" | "dates" | "tasks" | "done";

const KIND: Record<Kind, { label: string; cls: string }> = {
  message: { label: "Message", cls: "msg" }, dates: { label: "Dates", cls: "dates" }, task: { label: "Task", cls: "task" }, todo: { label: "To-do", cls: "todo" },
};
const STATUS: Record<Status, string> = { open: "Open", progress: "In progress", waiting: "Waiting", done: "Done" };
const PRIO: Record<Prio, string> = { urgent: "Urgent", high: "High", normal: "Normal", low: "Low" };
const PRIO_RANK: Record<Prio, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
const initials = (n: string) => n.split(/\s+/).slice(0, 2).map((w) => w[0] ?? "").join("").toUpperCase();

/** "12m left", "Overdue 1h 5m", "Due Fri 19 Dec". */
function timer(due: string | null, now: number): { text: string; cls: string } | null {
  if (!due) return null;
  const ms = Date.parse(due) - now;
  const fmt = (m: number) => (m < 60 ? `${m}m` : m < 60 * 48 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d`);
  const mins = Math.round(Math.abs(ms) / 60000);
  if (ms < 0) return { text: `Overdue ${fmt(mins)}`, cls: "late" };
  if (mins < 15) return { text: `${fmt(mins)} left`, cls: "soon" };
  if (mins > 60 * 48) return { text: `Due ${new Date(due).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}`, cls: "" };
  return { text: `${fmt(mins)} left`, cls: mins < 60 ? "soon" : "" };
}
const ago = (iso: string, now: number) => { const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60000)); return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`; };

export default function VaPage() {
  return <StaffGate>{() => <main className="wrap"><div className="wide va-page"><Desk /></div></main>}</StaffGate>;
}

function Desk() {
  const [data, setData] = useState<Resp | null>(null);
  const [err, setErr] = useState("");
  const [view, setView] = useState<View>("open");
  const [sel, setSel] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [now, setNow] = useState(Date.now());
  const load = useCallback(() => api<Resp>("/api/va").then((d) => { setData(d); setErr(""); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); const a = setInterval(load, 60_000); const b = setInterval(() => setNow(Date.now()), 15_000); return () => { clearInterval(a); clearInterval(b); }; }, [load]);
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("t"); if (t) setSel(t); }, []);

  const list = useMemo(() => {
    if (!data) return [];
    const me = data.me.id;
    const late = (t: Ticket) => t.status !== "done" && !!t.due_at && Date.parse(t.due_at) < now;
    const f: Record<View, (t: Ticket) => boolean> = {
      open: (t) => t.status !== "done", mine: (t) => t.status !== "done" && t.assignee === me, unassigned: (t) => t.status !== "done" && !t.assignee,
      overdue: late, message: (t) => t.status !== "done" && t.kind === "message", dates: (t) => t.status !== "done" && t.kind === "dates",
      tasks: (t) => t.status !== "done" && (t.kind === "task" || t.kind === "todo"), done: (t) => t.status === "done",
    };
    const needle = q.trim().toLowerCase();
    return data.tickets.filter(f[view]).filter((t) => !needle || `va-${t.ref} ${t.title} ${t.body}`.toLowerCase().includes(needle))
      .sort((a, b) => view === "done" ? Date.parse(b.done_at ?? b.updated_at) - Date.parse(a.done_at ?? a.updated_at)
        : (Number(late(b)) - Number(late(a))) || (PRIO_RANK[a.priority] - PRIO_RANK[b.priority]) || ((a.due_at ? Date.parse(a.due_at) : Infinity) - (b.due_at ? Date.parse(b.due_at) : Infinity)));
  }, [data, view, q, now]);

  if (!data) return err ? <p className="callout">{err}</p> : <p className="muted">Loading tickets…</p>;
  const open = data.tickets.filter((t) => t.status !== "done");
  const count = (v: View) => v === "done" ? data.tickets.filter((t) => t.status === "done").length
    : v === "open" ? open.length : v === "mine" ? open.filter((t) => t.assignee === data.me.id).length : v === "unassigned" ? open.filter((t) => !t.assignee).length
    : v === "overdue" ? open.filter((t) => t.due_at && Date.parse(t.due_at) < now).length : v === "message" ? open.filter((t) => t.kind === "message").length
    : v === "dates" ? open.filter((t) => t.kind === "dates").length : open.filter((t) => t.kind === "task" || t.kind === "todo").length;
  const views: [View, string][] = [["open", "All open"], ["mine", "Mine"], ["unassigned", "Unassigned"], ["overdue", "Overdue"], ["message", "Messages"], ["dates", "Dates"], ["tasks", "Tasks & to-dos"], ["done", "Done"]];
  const current = data.tickets.find((t) => t.id === sel) ?? null;
  const who = (id: string | null) => data.team.find((p) => p.id === id)?.name ?? null;

  return (<>
    <header className="va-head">
      <div className="grow"><span className="label">Virtual assistants</span><h1>VA Desk</h1>
        <p className="muted">Guests waiting for a reply, empty nights to fill and your team&apos;s tasks, all as tickets. Take one, work it, mark it done.</p></div>
      <button className="btn primary" onClick={() => setCreating(true)}>+ New ticket</button>
    </header>
    <div className="va-stats">
      {([["Open", open.length, ""], ["Mine", count("mine"), ""], ["Unassigned", count("unassigned"), count("unassigned") ? "warn" : ""], ["Overdue", count("overdue"), count("overdue") ? "bad" : ""]] as const).map(([l, n, c]) =>
        <div key={l} className={`va-stat ${c}`}><b>{n}</b><span>{l}</span></div>)}
    </div>
    {err && <p className="callout">{err}</p>}
    <div className={`va-desk${current ? " has-sel" : ""}`}>
      <section className="va-list">
        <div className="va-tabs" role="tablist">{views.map(([v, l]) => <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}>{l}<span>{count(v)}</span></button>)}</div>
        <input className="va-search" type="search" placeholder="Search tickets" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tickets" />
        {list.length === 0 ? <div className="va-empty">{view === "done" ? "Nothing closed in the last 14 days." : "No tickets here. Nice work."}</div> :
          <div className="va-rows">{list.map((t) => {
            const tm = t.status === "done" ? null : timer(t.due_at, now);
            const name = who(t.assignee);
            return <button key={t.id} className={`va-row${sel === t.id ? " on" : ""}${t.status === "done" ? " done" : ""}`} onClick={() => setSel(t.id)}>
              <span className={`va-prio p-${t.priority}`} aria-label={`${PRIO[t.priority]} priority`} />
              <span className="va-main">
                <span className="va-meta"><span className="va-ref">VA-{t.ref}</span><span className={`va-kind k-${KIND[t.kind].cls}`}>{KIND[t.kind].label}</span><span className={`va-st s-${t.status}`}>{STATUS[t.status]}</span></span>
                <b className="va-title">{t.title}</b>
                <span className="va-sub">{t.kind === "message" && t.waiting_since && t.status !== "done" ? `Guest waiting ${ago(t.waiting_since, now).replace(" ago", "")}` : t.body.split("\n")[0]}{t.items ? ` · ${t.items_done}/${t.items} done` : ""}</span>
              </span>
              <span className="va-side">
                {tm ? <span className={`va-timer ${tm.cls}`}>{tm.text}</span> : t.status === "done" ? <span className="va-timer">{t.done_note || "Done"}</span> : null}
                <span className={`va-av${name ? "" : " none"}`} title={name ?? "Unassigned"}>{name ? initials(name) : "?"}</span>
              </span>
            </button>;
          })}</div>}
      </section>
      <section className="va-detail">
        {current ? <TicketView key={current.id} t={current} data={data} now={now} onBack={() => setSel(null)} reload={load} onDeleted={() => { setSel(null); load(); }} />
          : <div className="va-empty big">Pick a ticket to see it here.</div>}
      </section>
    </div>
    {creating && <NewTicket team={data.team} me={data.me.id} onClose={() => setCreating(false)} onMade={(id) => { setCreating(false); setView("open"); load().then(() => setSel(id)); }} />}
  </>);
}

function TicketView({ t, data, now, onBack, reload, onDeleted }: { t: Ticket; data: Resp; now: number; onBack: () => void; reload: () => Promise<void> | void; onDeleted: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [noteText, setNoteText] = useState("");
  const [item, setItem] = useState("");
  const loadD = useCallback(() => api<Detail>(`/api/va/${t.id}`).then(setD).catch((e) => setErr(e.message)), [t.id]);
  useEffect(() => { loadD(); }, [loadD, t.updated_at]);
  const patch = async (body: Record<string, unknown>) => { setBusy(true); setErr(""); try { await api(`/api/va/${t.id}`, { method: "PATCH", body }); await reload(); await loadD(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const post = async (body: Record<string, unknown>) => { setErr(""); try { await api(`/api/va/${t.id}`, { body }); await loadD(); reload(); return true; } catch (e) { setErr((e as Error).message); return false; } };
  const tm = t.status === "done" ? null : timer(t.due_at, now);
  const mine = t.assignee === data.me.id;
  const manual = t.kind === "task" || t.kind === "todo";
  const dueLocal = t.due_at ? new Date(Date.parse(t.due_at) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";

  return (<div className="va-ticket">
    <button className="va-back linkish" onClick={onBack}>‹ All tickets</button>
    <div className="va-th">
      <span className="va-meta"><span className="va-ref">VA-{t.ref}</span><span className={`va-kind k-${KIND[t.kind].cls}`}>{KIND[t.kind].label}</span><span className="muted small">opened {ago(t.created_at, now)}</span></span>
      <h2>{t.title}</h2>
      {tm && <div className={`va-bigtimer ${tm.cls}`}><span>{t.kind === "message" ? "Reply due" : "Due"}</span><b>{tm.text}</b>{t.kind === "message" && t.waiting_since && <small>Guest waiting since {new Date(t.waiting_since).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} · aim to reply within {data.replyMinutes} minutes</small>}</div>}
    </div>

    <div className="va-actions">
      {t.kind === "message" && t.thread_id && <Link className="btn primary" href={`/inbox?c=${t.thread_id}`}>Open the conversation</Link>}
      {t.kind === "dates" && <Link className="btn primary" href="/channels">Open the calendar</Link>}
      {t.kind === "dates" && t.property_id && <Link className="btn" href={`/staff/properties/${t.property_id}?s=calendar`}>Prices & minimum stay</Link>}
      {!mine && t.status !== "done" && <button className="btn" disabled={busy} onClick={() => patch({ assignee: "me" })}>Assign to me</button>}
      {t.status !== "done" ? <button className="btn" disabled={busy} onClick={() => patch({ status: "done" })}>Mark as done</button>
        : <button className="btn" disabled={busy} onClick={() => patch({ status: "open" })}>Reopen</button>}
    </div>

    <div className="va-fields">
      <label><span>Status</span><select value={t.status} disabled={busy} onChange={(e) => patch({ status: e.target.value })}>{(Object.keys(STATUS) as Status[]).map((s) => <option key={s} value={s}>{STATUS[s]}</option>)}</select></label>
      <label><span>Assigned to</span><select value={t.assignee ?? ""} disabled={busy} onChange={(e) => patch({ assignee: e.target.value || null })}><option value="">Nobody</option>{data.team.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === data.me.id ? " (you)" : ""}</option>)}</select></label>
      <label><span>Priority</span><select value={t.priority} disabled={busy} onChange={(e) => patch({ priority: e.target.value })}>{(Object.keys(PRIO) as Prio[]).map((p) => <option key={p} value={p}>{PRIO[p]}</option>)}</select></label>
      <label><span>Due</span><input type="datetime-local" value={dueLocal} disabled={busy} onChange={(e) => patch({ due_at: e.target.value ? new Date(e.target.value).toISOString() : null })} /></label>
    </div>

    {t.body && <div className="va-body">{t.body}</div>}
    {t.status === "done" && t.done_note && <p className="callout ok">{t.done_note}</p>}

    <div className="va-block">
      <h3>To-do list{d?.items.length ? <span className="muted small"> · {d.items.filter((i) => i.done).length} of {d.items.length} done</span> : null}</h3>
      {d?.items.length ? <div className="va-items">{d.items.map((i) => <div key={i.id} className={`va-item${i.done ? " done" : ""}`}>
        <label><input type="checkbox" checked={i.done} onChange={(e) => post({ action: "item-toggle", itemId: i.id, done: e.target.checked })} /><span>{i.text}</span></label>
        <button className="va-x" aria-label="Remove" onClick={() => post({ action: "item-del", itemId: i.id })}>×</button></div>)}</div> : null}
      <form className="va-add" onSubmit={async (e) => { e.preventDefault(); if (item.trim() && await post({ action: "item-add", text: item })) setItem(""); }}>
        <input type="text" placeholder="Add a to-do" value={item} maxLength={300} onChange={(e) => setItem(e.target.value)} /><button className="btn small" disabled={!item.trim()}>Add</button>
      </form>
    </div>

    <div className="va-block">
      <h3>Activity</h3>
      <div className="va-notes">{d?.notes.map((n) => n.system
        ? <div key={n.id} className="va-sys">{n.body} · {ago(n.created_at, now)}</div>
        : <div key={n.id} className="va-note"><span className="va-av">{initials(n.who || "?")}</span><div><b>{n.who}</b> <span className="muted small">{ago(n.created_at, now)}</span><p>{n.body}</p></div></div>)}</div>
      <form className="va-add" onSubmit={async (e) => { e.preventDefault(); if (noteText.trim() && await post({ action: "note", body: noteText })) setNoteText(""); }}>
        <textarea rows={2} placeholder="Add a note for the team" value={noteText} onChange={(e) => setNoteText(e.target.value)} /><button className="btn small primary" disabled={!noteText.trim()}>Post</button>
      </form>
    </div>
    {err && <p className="callout">{err}</p>}
    {manual && (data.me.admin || t.created_by === data.me.id) && <button className="linkish va-del" onClick={async () => {
      if (!(await confirmBox(`Delete VA-${t.ref}? This can't be undone.`))) return;
      try { await api(`/api/va/${t.id}`, { method: "DELETE" }); onDeleted(); } catch (e) { setErr((e as Error).message); }
    }}>Delete ticket</button>}
  </div>);
}

function NewTicket({ team, me, onClose, onMade }: { team: Person[]; me: string; onClose: () => void; onMade: (id: string) => void }) {
  const [f, setF] = useState({ kind: "task" as "task" | "todo", title: "", body: "", priority: "normal" as Prio, assignee: "", due: "" });
  const [items, setItems] = useState<string[]>([""]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  const save = async () => {
    setBusy(true); setErr("");
    try {
      const r = await api<{ id: string }>("/api/va", { body: { kind: f.kind, title: f.title, body: f.body, priority: f.priority, assignee: f.assignee || null, due_at: f.due ? new Date(f.due).toISOString() : null, items: items.filter((x) => x.trim()) } });
      onMade(r.id);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (<div className="va-modal" onClick={onClose}><div className="va-card" role="dialog" aria-modal="true" aria-label="New ticket" onClick={(e) => e.stopPropagation()}>
    <h2>New ticket</h2>
    <div className="seg" role="group" aria-label="Type"><button type="button" aria-pressed={f.kind === "task"} onClick={() => setF({ ...f, kind: "task" })}>Task</button><button type="button" aria-pressed={f.kind === "todo"} onClick={() => setF({ ...f, kind: "todo" })}>To-do list</button></div>
    <label className="va-f"><span>Title</span><input type="text" autoFocus maxLength={200} placeholder={f.kind === "todo" ? "e.g. Weekly checks" : "e.g. Update Wi-Fi details on all Wembley listings"} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
    <label className="va-f"><span>Details</span><textarea rows={3} value={f.body} placeholder="What needs doing, and anything they need to know" onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
    <div className="va-fields">
      <label><span>Assign to</span><select value={f.assignee} onChange={(e) => setF({ ...f, assignee: e.target.value })}><option value="">Nobody yet</option>{team.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === me ? " (you)" : ""}</option>)}</select></label>
      <label><span>Priority</span><select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as Prio })}>{(Object.keys(PRIO) as Prio[]).map((p) => <option key={p} value={p}>{PRIO[p]}</option>)}</select></label>
      <label><span>Due</span><input type="datetime-local" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></label>
    </div>
    <div className="va-f"><span>To-do list {f.kind === "task" ? "(optional)" : ""}</span>
      {items.map((x, i) => <input key={i} type="text" maxLength={300} placeholder={`Step ${i + 1}`} value={x} onChange={(e) => { const n = [...items]; n[i] = e.target.value; if (i === items.length - 1 && e.target.value) n.push(""); setItems(n); }} />)}
    </div>
    {err && <p className="callout">{err}</p>}
    <div className="va-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !f.title.trim()} onClick={save}>{busy ? "Creating…" : "Create ticket"}</button></div>
  </div></div>);
}
