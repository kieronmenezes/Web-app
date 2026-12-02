"use client";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import MaintenanceTabs from "@/components/MaintenanceTabs";
import StaffGate, { ServiceWarnings, type Me } from "@/components/StaffGate";
import { api, ago, poll, shrinkPhoto, ticket, waited, STATUS_LABEL, type VideoItem } from "@/components/client";
import Videos from "@/components/Videos";
import { langName } from "@/lib/languages";

type Row = {
  id: string; ref: number; title: string; category: string; severity: string; status: string; guest_name: string; ai_pending: boolean;
  created_at: string; updated_at: string; escalated_at: string | null; closed_at: string | null; assigned_tech_id: string | null;
  rating: number | null; property: string; assigned_name: string | null; photo_count: number;
};
type Stats = { fixed_by_ai: number; fixed: number; avg_rating: number | null };
type Detail = {
  id: string; ref: number; property: string; city: string; guestName: string; guestPhone: string; lang: string;
  category: string; title: string; description: string; descriptionEn: string | null; severity: string; status: string; aiPending: boolean;
  entryPermission: string | null; availability: string | null; assignedTechId: string | null; assignedName: string | null;
  fixNote: string | null; fixParts: string | null; fixCost: string | null; rating: number | null; ratingComment: string | null;
  createdAt: string; escalatedAt: string | null; closedAt: string | null;
  photos: { id: string; kind: string; url: string }[];
  videos: VideoItem[];
  alerts: { channel: string; status: string; tech_name: string | null; created_at: string }[];
  messages: { id: string; role: string; at: string; who: string | null; techId: string | null; text: string; original: string | null }[];
};
type Tech = { id: string; name: string; active: boolean; open_jobs: number };

export default function StaffPage() {
  return <StaffGate>{(me, services) => (
    <main className="wrap"><div className="wide"><MaintenanceTabs /><ServiceWarnings services={services} /><Suspense><Queue me={me} /></Suspense></div></main>
  )}</StaffGate>;
}

function Queue({ me }: { me: Me }) {
  const router = useRouter();
  const params = useSearchParams();
  const selected = params.get("issue");
  const [view, setView] = useState<"open" | "closed">("open");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try { const d = await api<{ issues: Row[]; stats: Stats }>(`/api/staff/issues?view=${view}`); setRows(d.issues); setStats(d.stats); setErr(""); }
    catch (e) { setErr((e as Error).message); }
  }, [view]);
  useEffect(() => { setRows(null); load(); return poll(load, 10000); }, [load]);

  const select = (id: string) => { router.replace(`/staff?issue=${id}`, { scroll: false }); if (window.innerWidth < 860) window.scrollTo(0, 0); };
  const waiting = rows?.filter((r) => r.status === "escalated") ?? [];
  const active = rows?.filter((r) => r.status === "assigned" || r.status === "on_the_way") ?? [];
  const withAi = rows?.filter((r) => r.status === "troubleshooting") ?? [];
  const mine = active.filter((r) => r.assigned_tech_id === me.id).length;

  const group = (title: string, items: Row[], hint: string) => (
    <div className="field">
      <span className="label">{title} · {items.length}</span>
      {items.length ? <div className="list">{items.map((r) => <Item key={r.id} r={r} current={r.id === selected} onClick={() => select(r.id)} />)}</div>
        : <p className="muted small">{hint}</p>}
    </div>
  );

  return (
    <div className="split">
      <aside className="field" style={{ gap: 16 }}>
        <div className="field" style={{ gap: 4 }}>
          <span className="label">Maintenance queue</span>
          <h1>{rows === null ? "Loading…" : waiting.length ? `${waiting.length} waiting for a technician` : "Queue is clear"}</h1>
        </div>
        <div className="kpis">
          <div className="kpi"><b>{waiting.length}</b><span>In queue</span></div>
          <div className="kpi"><b>{active.length}</b><span>In progress{mine ? ` · ${mine} yours` : ""}</span></div>
          <div className="kpi"><b>{stats?.fixed_by_ai ?? "–"}</b><span>Fixed by AI help, 30 days</span></div>
          <div className="kpi"><b>{stats?.avg_rating ?? "–"}</b><span>Average rating</span></div>
        </div>
        <div className="seg" role="group" aria-label="Show" style={{ alignSelf: "flex-start" }}>
          <button aria-pressed={view === "open"} onClick={() => setView("open")}>Open</button>
          <button aria-pressed={view === "closed"} onClick={() => setView("closed")}>Closed</button>
        </div>
        {err && <p className="callout">{err}</p>}
        {rows && view === "open" && <>
          {group("Waiting", waiting, "Nothing waiting. Escalated issues appear here, emergencies first.")}
          {group("In progress", active, "No jobs in progress.")}
          {group("Guest trying AI help", withAi, "No guests are troubleshooting right now.")}
        </>}
        {rows && view === "closed" && group("Closed", rows, "Closed jobs appear here.")}
      </aside>
      <section style={{ minWidth: 0 }}>
        {selected ? <JobDetail key={selected} id={selected} me={me} onChange={load} />
          : <div className="empty">Select a job to see the photos, the AI conversation and the guest&apos;s access details, and to chat with the guest.</div>}
      </section>
    </div>
  );
}

function Item({ r, current, onClick }: { r: Row; current: boolean; onClick: () => void }) {
  return (
    <button className={`item ${r.status === "fixed" || r.status === "resolved" ? "" : r.severity}`} aria-current={current} onClick={onClick}>
      <span className="t">{r.title}</span>
      <span className={`pill s-${r.status}`}>{STATUS_LABEL[r.status]}</span>
      <span className="m">
        <span className="mono">{ticket(r.ref)}</span><span>{r.property}</span>
        {r.severity !== "routine" && <span className={`pill sev-${r.severity}`}>{r.severity === "emergency" ? "Emergency" : "Urgent"}</span>}
        {r.assigned_name && <span>{r.assigned_name.split(" ")[0]}</span>}
        <span>{r.status === "escalated" && r.escalated_at ? `waiting ${waited(r.escalated_at)}` : ago(r.closed_at ?? r.updated_at)}</span>
        {r.rating && <span>{"★".repeat(r.rating)}</span>}
      </span>
    </button>
  );
}

function JobDetail({ id, me, onChange }: { id: string; me: Me; onChange: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [team, setTeam] = useState<Tech[]>([]);
  const [err, setErr] = useState("");
  const [actionErr, setActionErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [assignTo, setAssignTo] = useState("");
  const [fixing, setFixing] = useState(false);

  const load = useCallback(async () => {
    try { const r = await api<{ issue: Detail }>(`/api/staff/issues/${id}`); setD(r.issue); setErr(""); }
    catch (e) { setErr((e as Error).message); }
  }, [id]);
  useEffect(() => { load(); api<{ team: Tech[] }>("/api/staff/team").then((t) => setTeam(t.team.filter((x) => x.active))).catch(() => {}); return poll(load, 5000); }, [load]);

  async function act(path: string, body?: unknown, form?: FormData) {
    setBusy(true); setActionErr("");
    try { await api(`/api/staff/issues/${id}/${path}`, form ? { form } : { body: body ?? {} }); await load(); onChange(); return true; }
    catch (e) { setActionErr((e as Error).message); return false; }
    finally { setBusy(false); }
  }

  if (err && !d) return <p className="callout">{err}</p>;
  if (!d) return <p className="muted">Loading job…</p>;

  const closed = d.status === "fixed" || d.status === "resolved";
  const report = d.photos.filter((p) => p.kind === "report");
  const after = d.photos.filter((p) => p.kind === "fix");
  const alertsSent = d.alerts.filter((a) => a.status === "sent").length;
  const alertsFailed = d.alerts.filter((a) => a.status === "failed").length;

  return (
    <div className="field" style={{ gap: 14 }}>
      <section className="panel">
        <div className="row">
          <span className="mono muted">{ticket(d.ref)}</span>
          <span className="muted">{d.property}{d.city ? `, ${d.city}` : ""}</span>
          <span className="muted">{d.category}</span>
          <span className={`pill sev-${d.severity}`}>{d.severity[0].toUpperCase() + d.severity.slice(1)}</span>
          <span className={`pill s-${d.status}`} style={{ marginLeft: "auto" }}>{STATUS_LABEL[d.status]}</span>
        </div>
        <h2>{d.title}</h2>
        <dl className="facts">
          <dt>Guest</dt><dd>{d.guestName}{d.lang !== "en" ? ` · writes in ${langName(d.lang)}` : ""}</dd>
          {d.guestPhone && <><dt>Phone</dt><dd><a href={`tel:${d.guestPhone}`}>{d.guestPhone}</a></dd></>}
          <dt>Reported</dt><dd>{ago(d.createdAt)}{d.status === "escalated" && d.escalatedAt ? ` · waiting ${waited(d.escalatedAt)}` : ""}</dd>
          {d.entryPermission && <><dt>Entry</dt><dd><b>{d.entryPermission}</b></dd></>}
          {d.availability && <><dt>When suits</dt><dd>{d.availability}</dd></>}
          {d.assignedName && <><dt>Assigned to</dt><dd>{d.assignedName}</dd></>}
          <dt>Alerts</dt><dd>{d.alerts.length ? `${alertsSent} sent${alertsFailed ? `, ${alertsFailed} failed` : ""}${d.alerts.every((a) => a.status === "skipped") ? " (Twilio not set up)" : ""}` : "None yet"}</dd>
        </dl>
        {report.length > 0 && <div className="photos">{report.map((p, i) => <a key={p.id} className="ph" href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={`Guest photo ${i + 1}`} /></a>)}</div>}
        <Videos videos={d.videos ?? []} label="Guest video" />

        {!closed && (
          <div className="field" style={{ gap: 10 }}>
            <div className="row">
              <select aria-label="Assign to" value={assignTo} onChange={(e) => setAssignTo(e.target.value)} style={{ flex: "1 1 200px", width: "auto" }}>
                <option value="">Assign to…</option>
                {team.map((t) => <option key={t.id} value={t.id}>{t.name}{t.id === me.id ? " (me)" : ""} · {t.open_jobs} open</option>)}
              </select>
              <button className="btn" disabled={busy || !assignTo} onClick={async () => { if (await act("assign", { techId: assignTo })) setAssignTo(""); }}>Assign</button>
              {d.assignedTechId !== me.id && <button className="btn primary" disabled={busy} onClick={() => act("assign", { techId: me.id })}>Take this job</button>}
            </div>
            <div className="row">
              {d.status === "assigned" && <button className="btn warn" disabled={busy} onClick={() => act("status", { status: "on_the_way" })}>On the way</button>}
              {!fixing && <button className="btn good" disabled={busy} onClick={() => setFixing(true)}>Mark fixed…</button>}
              {(d.status === "assigned" || d.status === "on_the_way") && <button className="btn small" disabled={busy} onClick={() => act("status", { status: "escalated" })}>Back to queue</button>}
            </div>
          </div>
        )}
        {actionErr && <p className="callout">{actionErr}</p>}
      </section>

      {fixing && !closed && <FixForm busy={busy} onCancel={() => setFixing(false)} onSubmit={async (form) => { if (await act("fix", undefined, form)) setFixing(false); }} />}

      {closed && (
        <section className="panel">
          <h3>{d.status === "resolved" ? "Fixed by the guest with AI help" : "Proof of fix"}</h3>
          {d.fixNote && <p style={{ whiteSpace: "pre-wrap" }}>{d.fixNote}</p>}
          {(d.fixParts || d.fixCost) && <dl className="facts">{d.fixParts && <><dt>Parts</dt><dd>{d.fixParts}</dd></>}{d.fixCost && <><dt>Cost</dt><dd>{Number(d.fixCost).toFixed(2)}</dd></>}</dl>}
          {after.length > 0 && <div className="photos">{after.map((p, i) => <a key={p.id} className="ph" href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={`After photo ${i + 1}`} /><span className="tag">After</span></a>)}</div>}
          <p>{d.rating ? <>Guest rating: <b style={{ color: "var(--amber)" }}>{"★".repeat(d.rating)}</b>{d.ratingComment ? ` “${d.ratingComment}”` : ""}</> : <span className="muted">The guest hasn&apos;t rated this yet.</span>}</p>
          <button className="btn small" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => act("status", { status: "escalated" })}>Reopen</button>
        </section>
      )}

      <section className="panel">
        <h3>Conversation</h3>
        <div className="chat" aria-live="polite">
          <div className="msg other"><div className="who">{d.guestName} · report</div>{d.descriptionEn ?? d.description}
            {d.descriptionEn && <details><summary>Original ({langName(d.lang)})</summary>{d.title}{"\n\n"}{d.description}</details>}</div>
          {d.messages.map((m) => {
            if (m.role === "system") return <div key={m.id} className="msg sys">{m.text} · {ago(m.at)}</div>;
            const mine = m.role === "staff" && m.techId === me.id;
            const cls = mine ? "me" : m.role === "ai" ? "ai" : m.role === "staff" ? "staff" : "other";
            const who = mine ? "You" : m.role === "ai" ? "TrustiHost assistant" : m.role === "staff" ? `${m.who ?? "Team"} · Maintenance` : d.guestName;
            return <div key={m.id} className={`msg ${cls}`}><div className="who">{who} · {ago(m.at)}</div>{m.text}
              {m.original && <details><summary>Original ({langName(d.lang)})</summary>{m.original}</details>}</div>;
          })}
          {d.aiPending && <div className="msg ai"><div className="who">TrustiHost assistant</div><span className="row" style={{ gap: 8 }}><span className="spin" /> Replying…</span></div>}
        </div>
        {!closed && (
          <div className="composer">
            <div className="grow"><textarea aria-label="Message the guest" rows={1} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)}
              onKeyDown={async (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); const t = text.trim(); if (t) { setText(""); if (!(await act("messages", { text: t }))) setText(t); } } }}
              placeholder={d.lang !== "en" ? `Message the guest (translated into ${langName(d.lang)})…` : "Message the guest…"} /></div>
            <button className="btn primary" disabled={busy || !text.trim()} onClick={async () => { const t = text.trim(); setText(""); if (!(await act("messages", { text: t }))) setText(t); }}>Send</button>
          </div>
        )}
      </section>
    </div>
  );
}

function FixForm({ busy, onCancel, onSubmit }: { busy: boolean; onCancel: () => void; onSubmit: (f: FormData) => void }) {
  const [note, setNote] = useState(""); const [parts, setParts] = useState(""); const [cost, setCost] = useState("");
  const [photos, setPhotos] = useState<{ blob: Blob; url: string }[]>([]); const [err, setErr] = useState("");
  return (
    <section className="panel">
      <h3>Proof of fix</h3>
      <div className="field"><label htmlFor="fx-note">What did you do?</label><textarea id="fx-note" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Replaced the shower cartridge, tested hot water for 5 minutes." /></div>
      <div className="row">
        <div className="field grow"><label htmlFor="fx-parts">Parts used</label><input id="fx-parts" type="text" maxLength={500} value={parts} onChange={(e) => setParts(e.target.value)} placeholder="Optional" /></div>
        <div className="field" style={{ flex: "0 1 140px" }}><label htmlFor="fx-cost">Cost</label><input id="fx-cost" type="text" inputMode="decimal" maxLength={12} value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0.00" /></div>
      </div>
      <div className="field"><span className="flabel">&quot;After&quot; photos</span>
        <div className="photos">
          {photos.map((p, i) => <div className="ph" key={p.url}><img src={p.url} alt={`After photo ${i + 1}`} /><button className="x" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos(photos.filter((x) => x !== p))}>×</button></div>)}
          {photos.length < 4 && <label className="addph" htmlFor="fx-photo">+ Add photo</label>}
        </div>
        <input id="fx-photo" type="file" accept="image/*" capture="environment" multiple hidden onChange={async (e) => {
          const files = Array.from(e.target.files ?? []).slice(0, 4 - photos.length); e.target.value = "";
          const next = [...photos];
          for (const f of files) { try { const b = await shrinkPhoto(f); next.push({ blob: b, url: URL.createObjectURL(b) }); } catch (x) { setErr((x as Error).message); } }
          setPhotos(next);
        }} />
      </div>
      {err && <p className="callout">{err}</p>}
      <div className="row" style={{ justifyContent: "space-between" }}>
        <button className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn good" disabled={busy || !note.trim()} onClick={() => {
          const f = new FormData(); f.set("note", note); f.set("parts", parts); f.set("cost", cost);
          photos.forEach((p, i) => f.append("photos", p.blob, `after-${i + 1}.jpg`)); onSubmit(f);
        }}>Mark fixed</button>
      </div>
    </section>
  );
}
