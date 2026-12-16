"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import MaintenanceTabs from "@/components/MaintenanceTabs";
import PushPrompt from "@/components/PushPrompt";
import StaffGate, { ServiceWarnings, type Me } from "@/components/StaffGate";
import { api, ago, poll, shrinkPhoto, ticket, waited, STATUS_LABEL, type VideoItem } from "@/components/client";
import Videos from "@/components/Videos";
import { langName } from "@/lib/languages";
import { categoryLook } from "@/lib/guest-issues";
import { QUICK_REPLIES } from "@/lib/quick-replies";

type Row = {
  id: string; ref: number; title: string; category: string; severity: string; status: string; guest_name: string; ai_pending: boolean;
  created_at: string; updated_at: string; escalated_at: string | null; closed_at: string | null; assigned_tech_id: string | null;
  rating: number | null; property: string; assigned_name: string | null; photo_count: number;
  guest_lang: string; last_role: string | null; last_text: string | null; last_at: string | null; needs_reply: boolean;
  /** For a maintenance company that works for several hosts: their login at this job's host, and the host's name. */
  as?: string; host?: string | null;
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
  site: Site | null;
};
type Site = {
  address: string | null; getIn: string | null; keys: string | null; building: string | null; lockbox: string | null; alarm: string | null; parking: string | null;
  wifiName: string | null; wifiPassword: string | null; fuseBox: string | null; stopcock: string | null; boiler: string | null;
  plumber: string | null; electrician: string | null; handyman: string | null; codesHidden: boolean;
};
type Tech = { id: string; name: string; active: boolean; open_jobs: number; cleaning_only?: boolean };
type Filter = "reply" | "waiting" | "active" | "mine" | "ai" | "all";

const SHORT_STATUS: Record<string, string> = { troubleshooting: "With AI", escalated: "Waiting", assigned: "Assigned", on_the_way: "On the way", fixed: "Fixed", resolved: "AI fixed" };
const tel = (n: string) => n.replace(/[^+0-9]/g, "");

function Glyph({ d, size = 18 }: { d: string; size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}
function CatIcon({ category, size = 40 }: { category: string; size?: number }) {
  const a = categoryLook(category);
  return <span className="ios-icon" style={{ background: a.tint, width: size, height: size }}><Glyph d={a.icon} size={Math.round(size * 0.55)} /></span>;
}
/** Is this job given to the signed-in person (at whichever host it belongs to)? */
const isMine = (r: Row, me: Me) => !!r.assigned_tech_id && r.assigned_tech_id === (r.as ?? me.id);
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

export default function StaffPage() {
  return <StaffGate>{(me, services) => (
    <main className="wrap"><div className="wide ib-page ios">{!me.maintenance_only && <><MaintenanceTabs /><ServiceWarnings services={services} owner={!!me.is_owner} />{me.is_admin && services.alerts && <TestAlerts meId={me.id} />}</>}<PushPrompt text="Know the moment a cleaner or guest messages you, even when TrustiHost isn't open." /><Suspense><Queue me={me} /></Suspense></div></main>
  )}</StaffGate>;
}

function Queue({ me }: { me: Me }) {
  const router = useRouter();
  const params = useSearchParams();
  const selected = params.get("issue");
  const startFix = params.get("fix") === "1";
  const [view, setView] = useState<"open" | "closed">("open");
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try { const d = await api<{ issues: Row[]; stats: Stats }>(`/api/staff/issues?view=${view}`); setRows(d.issues); setStats(d.stats); setErr(""); }
    catch (e) { setErr((e as Error).message); }
  }, [view]);
  useEffect(() => { setRows(null); load(); return poll(load, 8000); }, [load]);

  const open = rows ?? [];
  const counts = {
    reply: open.filter((r) => r.needs_reply).length,
    waiting: open.filter((r) => r.status === "escalated").length,
    active: open.filter((r) => r.status === "assigned" || r.status === "on_the_way").length,
    mine: open.filter((r) => isMine(r, me)).length,
    ai: open.filter((r) => r.status === "troubleshooting").length,
    all: open.length,
  };
  const shown = useMemo(() => {
    let list = open;
    if (view === "open") {
      if (filter === "reply") list = list.filter((r) => r.needs_reply);
      if (filter === "waiting") list = list.filter((r) => r.status === "escalated");
      if (filter === "active") list = list.filter((r) => r.status === "assigned" || r.status === "on_the_way");
      if (filter === "mine") list = list.filter((r) => isMine(r, me));
      if (filter === "ai") list = list.filter((r) => r.status === "troubleshooting");
    }
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) list = list.filter((r) => { const h = `${r.host ?? ""} ${r.title} ${r.property} ${r.guest_name} ${ticket(r.ref)} ${r.category}`.toLowerCase(); return words.every((w) => h.includes(w)); });
    return list;
  }, [open, view, filter, q, me]);

  const select = useCallback((id: string | null, fix = false) => {
    // A job at another host this person works for: move to their login there first (the page reloads on that host).
    const row = id ? rows?.find((r) => r.id === id) : null;
    if (id && row?.as && row.as !== me.id) { window.location.href = `/staff?issue=${id}&as=${row.as}${fix ? "&fix=1" : ""}`; return; }
    router.replace(id ? `/staff?issue=${id}${fix ? "&fix=1" : ""}` : "/staff", { scroll: false });
    if (id && window.innerWidth < 900) window.scrollTo(0, 0);
  }, [router, rows, me.id]);

  // j / k to move through the list, Esc to close the job.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
      if (e.key === "Escape" && selected) select(null);
      if (e.key !== "j" && e.key !== "k") return;
      const i = shown.findIndex((r) => r.id === selected);
      const next = shown[e.key === "j" ? Math.min(shown.length - 1, i + 1) : Math.max(0, i - 1)];
      if (next) select(next.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, selected, select]);

  const FILTERS: [Filter, string][] = [["all", "All open"], ["reply", "Needs reply"], ["waiting", "Waiting"], ["active", "In progress"], ["mine", "Mine"], ["ai", "With AI"]];

  return (
    <div className={`ib${selected ? " has-job" : ""}`}>
      <aside className="ib-list">
        <div className="ib-head">
          <div className="row" style={{ alignItems: "baseline" }}>
            <h1>{me.own_jobs_only ? "My jobs" : me.maintenance_only ? "Jobs" : "Inbox"}</h1>
            <div className="ios-seg" role="group" aria-label="Show" style={{ marginLeft: "auto" }}>
              <button aria-pressed={view === "open"} onClick={() => setView("open")}>Open</button>
              <button aria-pressed={view === "closed"} onClick={() => setView("closed")}>Closed</button>
            </div>
          </div>
          {view === "open" && <div className="mx-lanes" role="group" aria-label="Jump to">
            {([["waiting", "Waiting", counts.waiting], ["active", "In progress", counts.active], ["reply", "Needs reply", counts.reply]] as [Filter, string, number][]).map(([k, l, n]) => (
              <button key={k} className={`mx-lane ${k}`} aria-pressed={filter === k} onClick={() => setFilter(filter === k ? "all" : k)}><b>{n}</b><span>{l}</span></button>
            ))}
          </div>}
          {view === "open" && <div className="ib-stats">
            <span><b>{stats?.fixed ?? "–"}</b> fixed <small>30d</small></span>
            <span><b>{stats?.fixed_by_ai ?? "–"}</b> fixed by AI <small>30d</small></span><span><b>{stats?.avg_rating ?? "–"}</b>★ rating</span>
          </div>}
          <div className="ios-search">
            <Glyph d="M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13zM15.5 15.5 20 20" size={16} />
            <input type="search" aria-label="Search jobs" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search jobs, guests, listings" />
          </div>
          {view === "open" && <div className="ib-filters" role="group" aria-label="Filter">
            {FILTERS.map(([k, l]) => (
              <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)} className={k === "reply" && counts.reply ? "hot" : ""}>
                {l}{counts[k] ? <span className="n">{counts[k]}</span> : null}
              </button>
            ))}
          </div>}
        </div>
        {err && <p className="callout">{err}</p>}
        {rows === null ? <p className="muted ib-empty">Loading…</p> : shown.length === 0 ? (
          <div className="ib-empty"><span className="ib-empty-ic">✓</span><b>{q ? "No matches" : view === "closed" ? "No closed jobs yet" : filter === "reply" ? "All caught up" : "Nothing here"}</b>
            <span className="muted small">{q ? "Try another word." : view === "open" ? "New reports appear here as soon as guests send them." : "Fixed jobs appear here."}</span></div>
        ) : (
          <div className="ib-rows" role="list">
            {shown.map((r) => <Item key={r.id} r={r} me={me} current={r.id === selected} onClick={() => select(r.id)} onFix={() => select(r.id, true)} />)}
          </div>
        )}
        <p className="muted small ib-keys">Tip: tap <b>✓ Fixed</b> on a job to close it, or press <kbd>J</kbd> / <kbd>K</kbd> to move between jobs.</p>
      </aside>
      <section className="ib-detail">
        {selected ? <JobDetail key={selected} id={selected} me={me} startFix={startFix} onChange={load} onClose={() => select(null)}
          next={view === "open" ? shown.find((r) => r.id !== selected && r.status !== "fixed" && r.status !== "resolved") ?? null : null} onNext={(id) => select(id)} />
          : <div className="ib-none"><span className="ios-icon" style={{ background: "linear-gradient(125deg, #7a4dd8 0%, #5a35c8 40%, #3b178f 76%, #1f0c4a 100%)", width: 64, height: 64 }}><Glyph d="M4 5h16v11H8l-4 4z" size={32} /></span>
              <b>Choose a job</b><span className="muted">See the photos, what the guest tried, and reply. Replies are translated for the guest.</span></div>}
      </section>
    </div>
  );
}

function Item({ r, me, current, onClick, onFix }: { r: Row; me: Me; current: boolean; onClick: () => void; onFix: () => void }) {
  const open = r.status !== "fixed" && r.status !== "resolved";
  const when = r.status === "escalated" && r.escalated_at ? waited(r.escalated_at) : ago(r.last_at ?? r.closed_at ?? r.updated_at);
  const preview = r.last_text ? `${r.last_role === "guest" ? "" : r.last_role === "ai" ? "Assistant: " : r.last_role === "staff" ? "Team: " : ""}${r.last_text}` : r.guest_name;
  return (
    <div role="listitem" className={`ib-rowwrap${open ? " can-fix" : ""}`}>
    <button className={`ib-row${r.needs_reply ? " unread" : ""}`} aria-current={current} onClick={onClick}>
      <span className="ib-av"><CatIcon category={r.category} />{r.severity !== "routine" && r.status !== "fixed" && r.status !== "resolved" && <span className={`ib-sev ${r.severity}`} title={r.severity} />}</span>
      <span className="ib-main">
        <span className="ib-l1"><b>{r.title}</b><time>{when}</time></span>
        <span className="ib-l2">{r.host && <b>{r.host} · </b>}{r.property} · {r.guest_name}{r.guest_lang && r.guest_lang !== "en" ? ` · ${langName(r.guest_lang)}` : ""}</span>
        <span className="ib-l3">{preview}</span>
        <span className="ib-l4">
          <span className={`ios-pill st-${r.status}`}>{SHORT_STATUS[r.status] ?? r.status}</span>
          {r.severity === "emergency" && <span className="ios-pill red">Emergency</span>}
          {r.severity === "urgent" && <span className="ios-pill amber">Urgent</span>}
          {r.assigned_name && <span className="ios-pill plain">{isMine(r, me) ? "You" : r.assigned_name.split(" ")[0]}</span>}
          {r.photo_count > 0 && <span className="ios-pill plain">{r.photo_count} photo{r.photo_count > 1 ? "s" : ""}</span>}
          {r.rating && <span className="ios-pill plain">{"★".repeat(r.rating)}</span>}
        </span>
      </span>
      {r.needs_reply && <span className="ib-dot" aria-label="Needs a reply" />}
    </button>
    {open && <button className="ib-qfix" onClick={onFix} aria-label={`Mark “${r.title}” as fixed`} title="Mark as fixed"><Glyph d="M5 12.5l4.5 4.5L19 7.5" size={16} /><span>Fixed</span></button>}
    </div>
  );
}

function JobDetail({ id, me, startFix, onChange, onClose, next: nextJob, onNext }: { id: string; me: Me; startFix?: boolean; onChange: () => void; onClose: () => void; next: Row | null; onNext: (id: string) => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [team, setTeam] = useState<Tech[]>([]);
  const [err, setErr] = useState("");
  const [actionErr, setActionErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [fixing, setFixing] = useState(!!startFix);
  const [justFixed, setJustFixed] = useState(false);
  const [info, setInfo] = useState(false);
  const chatEnd = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const seen = useRef(0);

  const load = useCallback(async () => {
    try { const r = await api<{ issue: Detail }>(`/api/staff/issues/${id}`); setD(r.issue); setErr(""); }
    catch (e) { setErr((e as Error).message); }
  }, [id]);
  useEffect(() => {
    load();
    // Maintenance-only logins can only take jobs themselves, so they don't need the team list.
    if (!me.maintenance_only) api<{ team: Tech[] }>("/api/staff/team").then((t) => setTeam(t.team.filter((x) => x.active && !x.cleaning_only))).catch(() => {});
    return poll(load, 5000);
  }, [load, me.maintenance_only]);
  useEffect(() => {
    const n = d?.messages.length ?? 0;
    // Keep the newest message in view inside the chat pane (not the whole page).
    if (n !== seen.current) { seen.current = n; const el = chatEnd.current?.parentElement; if (el && el.scrollHeight > el.clientHeight + 2) el.scrollTo({ top: el.scrollHeight }); else if (el && window.innerWidth <= 900 && n > 0) (el.parentElement?.querySelector(".ib-compose") ?? chatEnd.current)?.scrollIntoView({ block: "end" }); }
  }, [d?.messages.length]);

  async function act(path: string, body?: unknown, form?: FormData) {
    setBusy(true); setActionErr("");
    try { await api(`/api/staff/issues/${id}/${path}`, form ? { form } : { body: body ?? {} }); await load(); onChange(); return true; }
    catch (e) { setActionErr((e as Error).message); return false; }
    finally { setBusy(false); }
  }
  async function send(t = text.trim()) {
    if (!t) return;
    setText("");
    if (!(await act("messages", { text: t }))) setText(t);
  }

  if (err && !d) return <p className="callout">{err}</p>;
  if (!d) return <div className="ib-none"><span className="spin" /></div>;

  const closed = d.status === "fixed" || d.status === "resolved";
  const report = d.photos.filter((p) => p.kind === "report");
  const after = d.photos.filter((p) => p.kind === "fix");
  const alertsSent = d.alerts.filter((a) => a.status === "sent").length;
  const alertsFailed = d.alerts.filter((a) => a.status === "failed").length;
  const mineJob = d.assignedTechId === me.id;
  const stage = closed ? "closing" : d.status === "assigned" || d.status === "on_the_way" ? "active" : "waiting";
  const replies = QUICK_REPLIES.filter((r) => r.when === "any" || r.when === stage || (stage === "active" && r.when === "closing"));

  // The one obvious next step before fixing (Mark as fixed is always on screen next to it).
  const next = closed ? null
    : !d.assignedTechId || d.status === "escalated" || d.status === "troubleshooting" ? { label: mineJob ? "Start job" : "Take this job", run: () => act("assign", { techId: me.id }) }
    : d.status === "assigned" ? { label: "I'm on the way", run: () => act("status", { status: "on_the_way" }) }
    : null;
  const step = closed ? 3 : d.status === "on_the_way" ? 2 : d.status === "assigned" ? 1 : 0;
  const STEPS = ["Reported", "Taken", "On the way", "Fixed"];

  const facts = (
    <div className="ib-info">
      <div className="ios-group">
        <div className="ios-cell guest"><span className="ib-avatar">{initials(d.guestName)}</span>
          <span className="grow"><b>{d.guestName}</b><span className="muted small">{d.lang !== "en" ? `Writes in ${langName(d.lang)} · auto-translated` : "Guest"}</span></span></div>
        {d.guestPhone && <div className="ios-cell actions">
          <a className="ios-act" href={`tel:${tel(d.guestPhone)}`}><Glyph d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /> Call</a>
          <a className="ios-act" href={`sms:${tel(d.guestPhone)}`}><Glyph d="M4 5h16v11H8l-4 4z" /> Text</a>
          <span className="muted small grow" style={{ textAlign: "right" }}>{d.guestPhone}</span>
        </div>}
      </div>
      <div className="ios-group">
        <div className="ios-cell"><span className="k">Listing</span><span className="v">{d.property}{d.city ? `, ${d.city}` : ""}</span></div>
        <div className="ios-cell"><span className="k">Reported</span><span className="v">{ago(d.createdAt)}{d.status === "escalated" && d.escalatedAt ? ` · waiting ${waited(d.escalatedAt)}` : ""}</span></div>
        {d.entryPermission && <div className="ios-cell"><span className="k">Entry</span><span className="v"><b>{d.entryPermission}</b></span></div>}
        {d.availability && <div className="ios-cell"><span className="k">When suits</span><span className="v">{d.availability}</span></div>}
        <div className="ios-cell"><span className="k">Category</span><span className="v">{d.category}</span></div>
        <div className="ios-cell"><span className="k">Ticket</span><span className="v mono">{ticket(d.ref)}</span></div>
        <div className="ios-cell"><span className="k">Alerts</span><span className="v">{d.alerts.length ? `${alertsSent} sent${alertsFailed ? `, ${alertsFailed} failed` : ""}${d.alerts.every((a) => a.status === "skipped") ? " (texts not set up)" : ""}` : "None yet"}</span></div>
      </div>
      {d.site && <SiteCard site={d.site} mine={mineJob} />}
      {!closed && <div className="ios-group">
        {me.maintenance_only
          ? <div className="ios-cell"><span className="k">Assigned to</span><span className="v">{mineJob ? "Me" : d.assignedName ?? "Nobody yet"}</span></div>
          : <label className="ios-cell" htmlFor="assign"><span className="k">Assigned to</span>
          <select id="assign" className="ios-select" value={d.assignedTechId ?? ""} disabled={busy} onChange={(e) => e.target.value && act("assign", { techId: e.target.value })}>
            <option value="" disabled>Nobody yet</option>
            {team.map((t) => <option key={t.id} value={t.id}>{t.id === me.id ? "Me" : t.name} · {t.open_jobs} open</option>)}
          </select></label>}
        {(d.status === "assigned" || d.status === "on_the_way") && <button className="ios-cell link" disabled={busy} onClick={() => act("status", { status: "escalated" })}>Put back in the queue</button>}
      </div>}
      {(report.length > 0 || (d.videos ?? []).length > 0) && <div className="ios-group pad">
        <span className="k">From the guest</span>
        {report.length > 0 && <div className="ib-photos">{report.map((p, i) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={`Guest photo ${i + 1}`} /></a>)}</div>}
        <Videos videos={d.videos ?? []} label="Guest video" />
      </div>}
    </div>
  );

  return (
    <div className="ib-job">
      <header className="ib-bar">
        <button className="ib-back" onClick={onClose} aria-label="Back to inbox">‹ Inbox</button>
        <CatIcon category={d.category} size={36} />
        <div className="grow" style={{ minWidth: 0 }}>
          <h2>{d.title}</h2>
          <span className="muted small">{(me.links?.length ?? 0) > 1 ? `${me.account_name} · ` : ""}{d.property} · {d.guestName}</span>
        </div>
        <span className={`ios-pill st-${d.status}`}>{STATUS_LABEL[d.status]}</span>
        {d.severity !== "routine" && !closed && <span className={`ios-pill ${d.severity === "emergency" ? "red" : "amber"}`}>{d.severity === "emergency" ? "Emergency" : "Urgent"}</span>}
        <button className="ib-info-btn" aria-pressed={info} onClick={() => setInfo(!info)}>Details</button>
      </header>
      <div className="mx-dock">
        <ol className="mx-track" aria-label="Job progress">
          {STEPS.map((l, i) => <li key={l} className={i < step ? "done" : i === step ? "now" : ""} aria-current={i === step ? "step" : undefined}><i>{i < step || (closed && i === 3) ? "✓" : i + 1}</i><span>{l}</span></li>)}
        </ol>
        {!closed && <div className="mx-acts">
          {next && <button className="mx-step" disabled={busy} onClick={next.run}>{next.label} →</button>}
          {!fixing && <button className="mx-fix" disabled={busy} onClick={() => setFixing(true)}><Glyph d="M5 12.5l4.5 4.5L19 7.5" size={20} /> Mark as fixed</button>}
        </div>}
      </div>
      {actionErr && <p className="callout">{actionErr}</p>}

      <div className={`ib-body${info ? " show-info" : ""}`}>
        <div className="ib-convo">
          {fixing && !closed && <FixForm busy={busy} category={d.category} onCancel={() => setFixing(false)} onSubmit={async (form) => { if (await act("fix", undefined, form)) { setFixing(false); setJustFixed(true); } }} />}
          {closed && justFixed && (
            <section className="mx-win" role="status" ref={(el) => { el?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }}>
              <span className="mx-win-ic"><Glyph d="M5 12.5l4.5 4.5L19 7.5" size={30} /></span>
              <b>Job fixed</b>
              <span>{d.guestName.split(" ")[0]} has been told and asked to rate the fix.</span>
              <div className="row">
                {nextJob ? <button className="mx-step" onClick={() => onNext(nextJob.id)}>Next job: {nextJob.title} →</button>
                  : <button className="mx-step" onClick={onClose}>Back to the inbox</button>}
                <button className="ios-btn ghost" onClick={() => setJustFixed(false)}>See the job</button>
              </div>
            </section>
          )}
          {closed && !justFixed && (
            <section className="ios-card done">
              <b>{d.status === "resolved" ? "Fixed by the guest with AI help" : "Fixed"}{d.closedAt ? ` · ${ago(d.closedAt)}` : ""}</b>
              {d.fixNote && <p style={{ whiteSpace: "pre-wrap" }}>{d.fixNote}</p>}
              {(d.fixParts || d.fixCost) && <p className="muted small">{d.fixParts && <>Parts: {d.fixParts}</>}{d.fixParts && d.fixCost && " · "}{d.fixCost && <>Cost: {Number(d.fixCost).toFixed(2)}</>}</p>}
              {after.length > 0 && <div className="ib-photos">{after.map((p, i) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={`After photo ${i + 1}`} /></a>)}</div>}
              <p>{d.rating ? <>Guest rating <b style={{ color: "#f5a400" }}>{"★".repeat(d.rating)}</b>{d.ratingComment ? ` “${d.ratingComment}”` : ""}</> : <span className="muted">Not rated yet.</span>}</p>
              <button className="ios-btn ghost" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => act("status", { status: "escalated" })}>Reopen</button>
            </section>
          )}
          <div className="ib-chat" aria-live="polite">
            <div className="ib-day">Reported {ago(d.createdAt)}</div>
            <div className="bub them"><div className="who">{d.guestName}</div>{d.descriptionEn ?? d.description}
              {report.length > 0 && <div className="ib-photos in">{report.slice(0, 4).map((p, i) => <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={`Guest photo ${i + 1}`} /></a>)}</div>}
              {d.descriptionEn && <details><summary>Original ({langName(d.lang)})</summary>{d.title}{"\n\n"}{d.description}</details>}</div>
            {d.messages.map((m) => {
              if (m.role === "system") return <div key={m.id} className="ib-day">{m.text} · {ago(m.at)}</div>;
              const mine = m.role === "staff" && m.techId === me.id;
              const cls = mine ? "me" : m.role === "ai" ? "ai" : m.role === "staff" ? "team" : "them";
              const who = mine ? null : m.role === "ai" ? "TrustiHost assistant" : m.role === "staff" ? (m.who ?? "Team") : d.guestName;
              return <div key={m.id} className={`bub ${cls}`}>{who && <div className="who">{who}</div>}{m.text}
                {m.original && <details><summary>Original ({langName(d.lang)})</summary>{m.original}</details>}
                <time>{ago(m.at)}</time></div>;
            })}
            {d.aiPending && <div className="bub ai"><div className="who">TrustiHost assistant</div><span className="typing"><i /><i /><i /></span></div>}
            <div ref={chatEnd} />
          </div>
          {!closed && !fixing && (
            <div className="ib-compose">
              <div className="ib-quick" role="group" aria-label="Quick replies">
                {replies.map((r) => <button key={r.label} disabled={busy} title={r.text} onClick={() => { setText(r.text); box.current?.focus(); }}>{r.label}</button>)}
              </div>
              <div className="ib-input">
                <textarea ref={box} aria-label="Message the guest" rows={1} maxLength={2000} value={text}
                  onChange={(e) => { setText(e.target.value); e.target.style.height = "auto"; e.target.style.height = Math.min(160, e.target.scrollHeight) + "px"; }}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
                  placeholder={d.lang !== "en" ? `Message ${d.guestName.split(" ")[0]} (sent in ${langName(d.lang)})` : `Message ${d.guestName.split(" ")[0]}`} />
                <button className="ib-send" aria-label="Send" disabled={busy || !text.trim()} onClick={() => send()}>
                  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
                </button>
              </div>
            </div>
          )}
        </div>
        {facts}
      </div>
    </div>
  );
}

/** Where the home is, how to get in, and where things are: everything needed on site. */
function SiteCard({ site, mine }: { site: Site; mine: boolean }) {
  const [show, setShow] = useState(false);
  const code = (v: string | null) => v === "hidden" ? <span className="muted">{mine ? "Ask the host" : "Shown once the job is yours"}</span>
    : v ? (show ? <b className="mono">{v}</b> : <button className="btn small" onClick={() => setShow(true)}>Show code</button>) : null;
  const rows: [string, React.ReactNode][] = ([
    ["How to get in", site.getIn], ["Keys", site.keys], ["Lockbox / keypad", code(site.lockbox)], ["Alarm", code(site.alarm)],
    ["Building access", site.building], ["Parking", site.parking],
    ["Wi-Fi", site.wifiName ? `${site.wifiName}${site.wifiPassword ? ` · ${site.wifiPassword}` : ""}` : null],
    ["Fuse box", site.fuseBox], ["Stopcock", site.stopcock], ["Boiler", site.boiler],
    ["Plumber", site.plumber], ["Electrician", site.electrician], ["Handyman", site.handyman],
  ] as [string, React.ReactNode][]).filter(([, v]) => v);
  if (!site.address && !rows.length) return null;
  return (
    <div className="ios-group">
      <div className="ios-cell"><span className="k"><b>Getting in</b></span></div>
      {site.address && <div className="ios-cell"><span className="k">Address</span><span className="v">{site.address}<br />
        <a href={`https://maps.google.com/?q=${encodeURIComponent(site.address)}`} target="_blank" rel="noreferrer">Open in Maps</a></span></div>}
      {rows.map(([k, v]) => <div key={k} className="ios-cell"><span className="k">{k}</span><span className="v" style={{ whiteSpace: "pre-wrap" }}>{v}</span></div>)}
    </div>
  );
}

const FIX_PICKS: [string, string][] = [
  ["Repaired", "Repaired the fault and tested it works."],
  ["Replaced a part", "Replaced the faulty part and tested it works."],
  ["Reset / restarted", "Reset it and checked it's working normally."],
  ["Unblocked / cleaned", "Cleared the blockage and checked it drains properly."],
  ["Adjusted / tightened", "Adjusted and tightened it, now working properly."],
  ["No fault found", "Checked it over and found no fault. Working normally."],
];

function FixForm({ busy, category, onCancel, onSubmit }: { busy: boolean; category: string; onCancel: () => void; onSubmit: (f: FormData) => void }) {
  const [note, setNote] = useState(""); const [parts, setParts] = useState(""); const [cost, setCost] = useState("");
  const [more, setMore] = useState(false); const [pick, setPick] = useState("");
  const [photos, setPhotos] = useState<{ blob: Blob; url: string }[]>([]); const [err, setErr] = useState("");
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, []);
  return (
    <section className="mx-sheet" ref={ref} aria-label="Mark as fixed">
      <div className="mx-sheet-head">
        <span className="mx-win-ic small"><Glyph d="M5 12.5l4.5 4.5L19 7.5" size={18} /></span>
        <div className="grow"><h3>Mark as fixed</h3><span className="muted small">Tap what you did, add a photo, done. The guest is told straight away.</span></div>
        <button className="mx-x" onClick={onCancel} aria-label="Cancel">×</button>
      </div>
      <div className="mx-picks" role="group" aria-label="What did you do?">
        {FIX_PICKS.map(([l, t]) => <button key={l} aria-pressed={pick === l} onClick={() => { setPick(l); setNote(t); }}>{l}</button>)}
      </div>
      <div className="field"><label htmlFor="fx-note">What did you do? *</label><textarea id="fx-note" rows={2} maxLength={2000} value={note} onChange={(e) => { setNote(e.target.value); setPick(""); }} placeholder={`e.g. Fixed the ${category.toLowerCase()} problem and tested it.`} /></div>
      <div className="mx-photos">
        {photos.map((p, i) => <div className="ph" key={p.url}><img src={p.url} alt={`After photo ${i + 1}`} /><button className="x" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos(photos.filter((x) => x !== p))}>×</button></div>)}
        {photos.length < 4 && <label className="mx-cam" htmlFor="fx-photo"><Glyph d="M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z" size={22} /><span>{photos.length ? "Add another" : "Add an \u201cafter\u201d photo"}</span></label>}
        <input id="fx-photo" type="file" accept="image/*" capture="environment" multiple hidden onChange={async (e) => {
          const files = Array.from(e.target.files ?? []).slice(0, 4 - photos.length); e.target.value = "";
          const next = [...photos];
          for (const f of files) { try { const b = await shrinkPhoto(f); next.push({ blob: b, url: URL.createObjectURL(b) }); } catch (x) { setErr((x as Error).message); } }
          setPhotos(next);
        }} />
      </div>
      {more ? <div className="row">
        <div className="field grow"><label htmlFor="fx-parts">Parts used</label><input id="fx-parts" type="text" maxLength={500} value={parts} onChange={(e) => setParts(e.target.value)} placeholder="Optional" /></div>
        <div className="field" style={{ flex: "0 1 140px" }}><label htmlFor="fx-cost">Cost</label><input id="fx-cost" type="text" inputMode="decimal" maxLength={12} value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0.00" /></div>
      </div> : <button className="mx-more" onClick={() => setMore(true)}>+ Add parts or cost (optional)</button>}
      {err && <p className="callout">{err}</p>}
      <button className="mx-fix big" disabled={busy || !note.trim()} onClick={() => {
        const f = new FormData(); f.set("note", note); f.set("parts", parts); f.set("cost", cost);
        photos.forEach((p, i) => f.append("photos", p.blob, `after-${i + 1}.jpg`)); onSubmit(f);
      }}><Glyph d="M5 12.5l4.5 4.5L19 7.5" size={20} /> {busy ? "Saving…" : note.trim() ? "Confirm fixed" : "Tap what you did first"}</button>
    </section>
  );
}

/** Admins: send a test text and phone call to themselves or anyone on the team, to check alerts reach them. */
function TestAlerts({ meId }: { meId: string }) {
  const [open, setOpen] = useState(false);
  const [team, setTeam] = useState<{ id: string; name: string; phone: string; receive_alerts: boolean; active: boolean; cleaning_only: boolean }[]>([]);
  const [who, setWho] = useState(meId);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (open && !team.length) api<{ team: typeof team }>("/api/staff/team").then((t) => setTeam(t.team.filter((x) => x.active && !x.cleaning_only))).catch(() => {}); }, [open, team.length]);
  const go = async () => {
    setBusy(true); setRes(null);
    try {
      const r = await api<{ name: string; to: string; sms?: string; call?: string }>("/api/staff/alerts/test", { body: { techId: who } });
      const bad = [r.sms !== "sent" && `Text failed: ${r.sms}`, r.call !== "sent" && `Call failed: ${r.call}`].filter(Boolean);
      setRes(bad.length ? { ok: false, text: bad.join(" · ") } : { ok: true, text: `Text and call sent to ${r.name} (${r.to}). The phone should ring within a minute.` });
    } catch (e) { setRes({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };
  const p = team.find((x) => x.id === who);
  return <details className="ios-card" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)} style={{ padding: "12px 16px" }}>
    <summary style={{ cursor: "pointer", fontWeight: 700 }}>Test text and call alerts</summary>
    <div className="row" style={{ gap: 8, flexWrap: "wrap", marginTop: 10, alignItems: "center" }}>
      <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Who to test">
        {team.length ? team.map((x) => <option key={x.id} value={x.id}>{x.id === meId ? `Me (${x.name})` : x.name}{x.phone ? "" : " (no number)"}</option>) : <option value={meId}>Me</option>}
      </select>
      <button className="btn primary small" disabled={busy} onClick={go}>{busy ? "Sending…" : "Send test text & call"}</button>
    </div>
    {p && !p.receive_alerts && <p className="muted small">{p.name} has alerts switched off, so they won&apos;t get real job alerts. Tick &ldquo;receive alerts&rdquo; for them on the Team page.</p>}
    {res && <p className={`callout${res.ok ? " ok" : ""}`} style={{ marginBottom: 0 }}>{res.text}</p>}
  </details>;
}
