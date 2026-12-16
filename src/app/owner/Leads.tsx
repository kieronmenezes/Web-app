"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/components/client";
import { alertBox, confirmBox } from "@/lib/dialog";

/**
 * Owner Portal → Leads: the sales pipeline. Leads come from the lead-gen agents (import their leads.csv, or they post to
 * /api/owner/leads/import), from website demo requests, or are added by hand. Rules: docs/sales/playbook.md.
 */

type Lead = {
  id: string; segment: string; source: string; business_name: string; company_number: string; legal_form: string; website: string; domain: string; town: string;
  listings: number | null; competitor: string; competitor_confidence: string; competitor_evidence: string; contact_name: string; contact_role: string;
  contact_email: string; contact_phone: string; contact_source: string; linkedin: string; score: number | null; tier: string; pains: string; status: string;
  next_step: string; follow_up_on: string | null; owner_name: string; notes: string; last_contacted_at: string | null; created_at: string; updated_at: string;
  drafts?: number; drafts_ready?: number;
};
type Draft = { id: string; kind: string; subject: string; body: string; compliance: string; sent_at: string | null };
type Event = { id: string; kind: string; text: string; by_name: string; created_at: string };

const SOURCES = ["Samuel Leeds community", "Samuel Leeds event", "Web search", "Competitor directory", "Companies House", "LinkedIn", "Referral", "Partner", "Website demo request", "Other"];
const COMPETITORS = ["Hostaway", "Guesty", "Lodgify", "Smoobu", "Hospitable", "Uplisting", "Beds24", "SuperControl", "Hostfully", "Hostify", "OwnerRez", "Tokeet", "Spreadsheets / none", "Other"];
const LEGAL: [string, string][] = [["ltd", "Limited company"], ["llp", "LLP"], ["plc", "PLC"], ["sole_trader", "Sole trader"], ["partnership", "Partnership"], ["unknown", "Not checked"]];
const CORPORATE = ["ltd", "llp", "plc"];
const STATUS: [string, string][] = [["new", "New"], ["qualified", "Qualified"], ["drafted", "Drafted"], ["approved", "Ready to send"], ["contacted", "Contacted"], ["replied", "Replied"], ["demo", "Demo"], ["trial", "On trial"], ["won", "Won"], ["lost", "Lost"], ["do_not_contact", "Do not contact"]];
const STATUS_NAME = Object.fromEntries(STATUS);
/** Board columns: drafted and approved share one. */
const COLUMNS: { key: string; name: string; has: string[] }[] = [
  { key: "new", name: "New", has: ["new"] }, { key: "qualified", name: "Qualified", has: ["qualified"] }, { key: "approved", name: "Drafts", has: ["drafted", "approved"] },
  { key: "contacted", name: "Contacted", has: ["contacted"] }, { key: "replied", name: "Replied", has: ["replied"] }, { key: "demo", name: "Demo", has: ["demo"] },
  { key: "trial", name: "On trial", has: ["trial"] }, { key: "won", name: "Won", has: ["won"] }, { key: "lost", name: "Lost", has: ["lost"] },
];
const OPEN = ["new", "qualified", "drafted", "approved", "contacted", "replied", "demo", "trial"];
const KIND: Record<string, string> = { email1: "Email 1", email2: "Email 2", email3: "Email 3", linkedin: "LinkedIn note", call: "Call script", post: "Community post" };
const CSV_COLS = ["id", "found_on", "segment", "source", "business_name", "company_number", "legal_form", "website", "town", "listings", "competitor", "competitor_confidence", "competitor_evidence",
  "contact_name", "contact_role", "contact_email", "contact_phone", "contact_source", "linkedin", "score", "tier", "pains", "status", "next_step", "follow_up_on", "owner_name", "notes"];

const today = () => new Date().toISOString().slice(0, 10);
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "–");
const when = (d: string) => new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const gbp = (pence: number) => "£" + Math.round(pence / 100).toLocaleString("en-GB");
const isSL = (l: Lead) => /samuel leeds/i.test(l.source);
const due = (l: Lead) => !!l.follow_up_on && l.follow_up_on <= today() && OPEN.includes(l.status);

/** Why an email can't be sent to this lead yet ("" when it can). Mirrors the playbook's compliance rules. */
function blockedReason(l: Lead, d?: Draft) {
  if (l.status === "do_not_contact") return "They asked not to be contacted.";
  if (d && /^blocked/i.test(d.compliance)) return d.compliance;
  if (!l.contact_email) return "No published email for this business.";
  if (l.status !== "demo" && l.status !== "replied" && l.status !== "trial" && !CORPORATE.includes(l.legal_form))
    return "Only limited companies, LLPs and PLCs can be emailed cold. Check the legal form on Companies House, or reach them through the community instead.";
  if (d && !/^pass/i.test(d.compliance)) return "This draft hasn't passed the compliance check yet.";
  return "";
}

export default function Leads() {
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [pro, setPro] = useState(0);
  const [err, setErr] = useState("");
  const [view, setView] = useState<"board" | "table" | "today">("board");
  const [q, setQ] = useState("");
  const [seg, setSeg] = useState("");
  const [src, setSrc] = useState("");
  const [comp, setComp] = useState("");
  const [tier, setTier] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const load = () => api<{ leads: Lead[]; proPence: number }>("/api/owner/leads").then((r) => { setLeads(r.leads); setPro(r.proPence); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  const shown = useMemo(() => (leads ?? []).filter((l) => {
    if (l.status === "do_not_contact" && !q) return false;
    if (seg && l.segment !== seg) return false;
    if (src === "samuel" ? !isSL(l) : src && l.source !== src) return false;
    if (comp && l.competitor.toLowerCase() !== comp.toLowerCase()) return false;
    if (tier && l.tier !== tier) return false;
    if (q) { const t = q.toLowerCase(); return [l.business_name, l.town, l.contact_name, l.contact_email, l.domain, l.competitor, l.notes].some((v) => v?.toLowerCase().includes(t)); }
    return true;
  }), [leads, q, seg, src, comp, tier]);

  if (err) return <p className="callout">{err}</p>;
  if (!leads) return <p className="muted">Loading leads…</p>;

  const move = async (id: string, status: string) => {
    const l = leads.find((x) => x.id === id);
    if (!l || l.status === status || (status === "approved" && l.status === "drafted")) return;
    setLeads(leads.map((x) => (x.id === id ? { ...x, status } : x)));
    try { await api(`/api/owner/leads/${id}`, { method: "PATCH", body: { status } }); } catch (e) { alertBox((e as Error).message); load(); }
  };
  const used = (k: keyof Lead) => [...new Set(leads.map((l) => String(l[k] ?? "")).filter(Boolean))].sort();

  return (<>
    <Stats leads={leads} pro={pro} onPick={(f) => { setSeg(""); setComp(""); setTier(""); setQ(""); setSrc(f === "samuel" ? "samuel" : ""); if (f === "today") setView("today"); }} />

    <section className="panel ld-bar">
      <div className="row">
        <div className="seg" role="group" aria-label="View">
          {([["board", "Pipeline"], ["table", "All leads"], ["today", "Follow-ups"]] as const).map(([k, n]) => <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>{n}</button>)}
        </div>
        <input className="grow" type="search" placeholder="Search business, town, contact…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search leads" />
        <button className="btn small primary" onClick={() => setAdding(true)}>+ Add lead</button>
        <button className="btn small" onClick={() => setImporting(true)}>Import</button>
        <button className="btn small" onClick={() => exportCsv(shown)}>Export</button>
      </div>
      <div className="row ld-filters">
        <select value={src} onChange={(e) => setSrc(e.target.value)} aria-label="Source"><option value="">All sources</option><option value="samuel">Samuel Leeds (all)</option>{[...new Set([...SOURCES, ...used("source")])].map((s) => <option key={s}>{s}</option>)}</select>
        <select value={seg} onChange={(e) => setSeg(e.target.value)} aria-label="Segment"><option value="">Managers and hosts</option><option value="A">Property managers</option><option value="B">Individual hosts</option></select>
        <select value={comp} onChange={(e) => setComp(e.target.value)} aria-label="Competitor"><option value="">Any tool</option>{used("competitor").map((s) => <option key={s}>{s}</option>)}</select>
        <select value={tier} onChange={(e) => setTier(e.target.value)} aria-label="Tier"><option value="">Any tier</option>{["A", "B", "C"].map((t) => <option key={t} value={t}>Tier {t}</option>)}</select>
        {(q || seg || src || comp || tier) && <button className="btn small" onClick={() => { setQ(""); setSeg(""); setSrc(""); setComp(""); setTier(""); }}>Clear</button>}
        <span className="muted small">{shown.length} of {leads.filter((l) => l.status !== "do_not_contact").length}</span>
      </div>
    </section>

    {leads.length === 0 ? <Empty onAdd={() => setAdding(true)} onImport={() => setImporting(true)} />
      : view === "board" ? <Board leads={shown} onOpen={setOpen} onMove={move} />
      : view === "table" ? <Table leads={shown} onOpen={setOpen} />
      : <Today leads={shown} onOpen={setOpen} />}

    {open && <Drawer id={open} onClose={() => setOpen(null)} onChange={load} onDeleted={() => { setOpen(null); load(); }} />}
    {adding && <AddLead onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); load(); setOpen(id); }} />}
    {importing && <Import onClose={() => setImporting(false)} onDone={() => { setImporting(false); load(); }} />}
  </>);
}

function Stats({ leads, pro, onPick }: { leads: Lead[]; pro: number; onPick: (f: string) => void }) {
  const live = leads.filter((l) => OPEN.includes(l.status));
  const won = leads.filter((l) => l.status === "won");
  const sl = leads.filter((l) => isSL(l) && l.status !== "do_not_contact");
  const ready = leads.reduce((n, l) => n + (l.drafts_ready ?? 0), 0);
  const value = (ls: Lead[]) => ls.reduce((n, l) => n + (l.listings ?? 0), 0) * pro;
  const contacted = leads.filter((l) => ["contacted", "replied", "demo", "trial", "won", "lost"].includes(l.status));
  const replied = contacted.filter((l) => l.status !== "contacted" && l.status !== "lost");
  const count = (key: (l: Lead) => string) => {
    const m = new Map<string, { n: number; won: number }>();
    for (const l of leads) { if (l.status === "do_not_contact") continue; const k = key(l) || "Not known"; const v = m.get(k) ?? { n: 0, won: 0 }; v.n++; if (l.status === "won") v.won++; m.set(k, v); }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 7);
  };
  const bySource = count((l) => l.source);
  const byComp = count((l) => l.competitor);
  const max = (rows: [string, { n: number }][]) => Math.max(1, ...rows.map(([, v]) => v.n));
  return (<>
    <div className="kpis">
      <button className="kpi ld-kpi" onClick={() => onPick("")}><b>{live.length}</b><span>Open leads · {gbp(value(live))}/mo if all won on Pro</span></button>
      <button className="kpi ld-kpi" onClick={() => onPick("today")}><b>{leads.filter(due).length}</b><span>Follow-ups due</span></button>
      <div className="kpi"><b>{ready}</b><span>Drafts ready to send</span></div>
      <div className="kpi"><b>{contacted.length ? `${Math.round((replied.length / contacted.length) * 100)}%` : "–"}</b><span>Reply rate ({replied.length} of {contacted.length})</span></div>
      <div className="kpi"><b>{leads.filter((l) => l.status === "demo").length}</b><span>Demos in progress</span></div>
      <div className="kpi"><b>{won.length}</b><span>Won · {gbp(value(won))}/mo</span></div>
      <button className="kpi ld-kpi ld-sl" onClick={() => onPick("samuel")}><b>{sl.length}</b><span>From the Samuel Leeds community · {sl.filter((l) => l.status === "won").length} won</span></button>
    </div>
    {leads.length > 0 && <div className="own-grid">
      <section className="panel"><h3>Where leads come from</h3><Bars rows={bySource} max={max(bySource)} /></section>
      <section className="panel"><h3>Tools they use now</h3><Bars rows={byComp} max={max(byComp)} /></section>
    </div>}
  </>);
}

function Bars({ rows, max }: { rows: [string, { n: number; won: number }][]; max: number }) {
  return <div className="ld-bars">{rows.map(([k, v]) => (
    <div key={k}><span className="ld-bar-k">{k}</span><div className="own-meter"><span style={{ width: `${(v.n / max) * 100}%` }} /></div><span className="ld-bar-v">{v.n}{v.won ? <small> · {v.won} won</small> : null}</span></div>
  ))}</div>;
}

/** When a drag last ended: the browser can fire a click as a drag ends, which shouldn't open the lead. */
let dragEnded = 0;

function Card({ l, onOpen }: { l: Lead; onOpen: (id: string) => void }) {
  return (
    <button className={`ld-card${due(l) ? " due" : ""}`} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", l.id)} onDragEnd={() => { dragEnded = Date.now(); }}
      onClick={() => { if (Date.now() - dragEnded > 400) onOpen(l.id); }}>
      <span className="ld-card-top"><b>{l.business_name}</b>{l.tier && <span className={`ld-tier t${l.tier}`}>{l.tier}</span>}</span>
      <span className="muted small">{[l.town, l.listings ? `${l.listings} listings` : "", l.segment === "B" ? "Host" : ""].filter(Boolean).join(" · ") || "–"}</span>
      <span className="ld-tags">
        {l.competitor && <span className="ld-tag">{l.competitor}{l.competitor_confidence === "likely" ? "?" : ""}</span>}
        {isSL(l) && <span className="ld-tag sl">Samuel Leeds</span>}
        {(l.drafts_ready ?? 0) > 0 && <span className="ld-tag ok">{l.drafts_ready} ready</span>}
        {l.status === "drafted" && <span className="ld-tag">Needs check</span>}
      </span>
      {l.follow_up_on && OPEN.includes(l.status) && <span className={`small ${due(l) ? "ld-due" : "muted"}`}>Follow up {l.follow_up_on === today() ? "today" : day(l.follow_up_on)}</span>}
    </button>
  );
}

function Board({ leads, onOpen, onMove }: { leads: Lead[]; onOpen: (id: string) => void; onMove: (id: string, status: string) => void }) {
  const [over, setOver] = useState("");
  return (
    <div className="ld-board" aria-label="Pipeline">
      {COLUMNS.map((c) => {
        const ls = leads.filter((l) => c.has.includes(l.status)).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
        return (
          <section key={c.key} className={`ld-col${over === c.key ? " over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(c.key); }} onDragLeave={() => setOver("")}
            onDrop={(e) => { e.preventDefault(); setOver(""); const id = e.dataTransfer.getData("text/plain"); if (id) onMove(id, c.key); }}>
            <h4>{c.name} <em>{ls.length}</em></h4>
            {ls.map((l) => <Card key={l.id} l={l} onOpen={onOpen} />)}
            {!ls.length && <p className="muted small ld-none">Drag a lead here</p>}
          </section>
        );
      })}
    </div>
  );
}

function Table({ leads, onOpen }: { leads: Lead[]; onOpen: (id: string) => void }) {
  const [sort, setSort] = useState<[keyof Lead, number]>(["score", -1]);
  const rows = [...leads].sort((a, b) => { const x = a[sort[0]] ?? "", y = b[sort[0]] ?? ""; return (x < y ? -1 : x > y ? 1 : 0) * sort[1]; });
  const th = (k: keyof Lead, n: string) => <th><button className="ld-sort" onClick={() => setSort([k, sort[0] === k ? -sort[1] : -1])}>{n}{sort[0] === k ? (sort[1] > 0 ? " ↑" : " ↓") : ""}</button></th>;
  return (
    <section className="panel"><div className="scroll-x"><table className="table ld-table">
      <thead><tr>{th("business_name", "Business")}{th("status", "Stage")}{th("score", "Score")}{th("listings", "Listings")}{th("competitor", "Uses")}{th("source", "Source")}{th("contact_name", "Contact")}{th("follow_up_on", "Follow up")}</tr></thead>
      <tbody>{rows.map((l) => (
        <tr key={l.id} onClick={() => onOpen(l.id)} className="ld-row">
          <td><b>{l.business_name}</b><div className="muted small">{l.town || l.domain || "–"}</div></td>
          <td><span className={`pill ${l.status === "won" ? "s-fixed" : l.status === "lost" || l.status === "do_not_contact" ? "sev-routine" : "s-troubleshooting"}`}>{STATUS_NAME[l.status]}</span></td>
          <td>{l.score ?? "–"}{l.tier && <span className={`ld-tier t${l.tier}`}>{l.tier}</span>}</td>
          <td>{l.listings ?? "–"}</td><td>{l.competitor || "–"}</td><td className="small">{l.source || "–"}</td>
          <td className="small">{l.contact_name || "–"}<div className="muted">{l.legal_form !== "unknown" ? LEGAL.find(([k]) => k === l.legal_form)?.[1] : ""}</div></td>
          <td className={due(l) ? "ld-due" : ""}>{OPEN.includes(l.status) ? day(l.follow_up_on) : "–"}</td>
        </tr>))}</tbody>
    </table></div>{!rows.length && <p className="muted small">No leads match.</p>}</section>
  );
}

function Today({ leads, onOpen }: { leads: Lead[]; onOpen: (id: string) => void }) {
  const dueNow = leads.filter(due).sort((a, b) => (a.follow_up_on! < b.follow_up_on! ? -1 : 1));
  const ready = leads.filter((l) => (l.drafts_ready ?? 0) > 0 && l.status !== "do_not_contact");
  const check = leads.filter((l) => l.status === "drafted");
  const fresh = leads.filter((l) => l.status === "new" && l.tier === "A");
  const group = (title: string, hint: string, ls: Lead[]) => (
    <section className="panel"><h3>{title} <span className="muted small">· {ls.length}</span></h3><p className="muted small">{hint}</p>
      {ls.length ? <div className="ld-list">{ls.map((l) => <Card key={l.id} l={l} onOpen={onOpen} />)}</div> : <p className="muted small">Nothing here. Nice.</p>}</section>
  );
  return (<>
    {group("Follow-ups due", "Leads whose follow-up date is today or earlier.", dueNow)}
    {group("Drafts ready to send", "Passed the compliance check. Open one, send it from your email, then press Mark sent.", ready)}
    {group("Drafts waiting for a check", "Run the compliance-checker agent, or read them yourself and set the check result.", check)}
    {group("New tier A leads", "The best new leads, not yet qualified.", fresh)}
  </>);
}

function Empty({ onAdd, onImport }: { onAdd: () => void; onImport: () => void }) {
  return (
    <section className="panel empty ld-empty">
      <h3>No leads yet</h3>
      <p>Run the lead-gen team in Claude Code (<span className="mono">/lead-gen 15 property managers using Hostaway</span>) and import its <span className="mono">leads.csv</span>, add one by hand, or wait for demo requests from the website.</p>
      <div className="row" style={{ justifyContent: "center" }}><button className="btn primary" onClick={onAdd}>+ Add a lead</button><button className="btn" onClick={onImport}>Import a CSV</button></div>
    </section>
  );
}

/** Drawers cover the whole window, whatever the page around them does with positioning. */
function Overlay({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = o; }; }, []);
  return createPortal(<div className="ld-scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>{children}</div>, document.body);
}

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return <label className={`field${wide ? " ld-wide" : ""}`}><span className="label">{label}</span>{children}</label>;
}

function Drawer({ id, onClose, onChange, onDeleted }: { id: string; onClose: () => void; onChange: () => void; onDeleted: () => void }) {
  const [data, setData] = useState<{ lead: Lead; drafts: Draft[]; events: Event[] } | null>(null);
  const [f, setF] = useState<Lead | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const take = (r: { lead: Lead; drafts: Draft[]; events: Event[] }) => { setData(r); setF(r.lead); };
  useEffect(() => { api<{ lead: Lead; drafts: Draft[]; events: Event[] }>(`/api/owner/leads/${id}`).then(take).catch((e) => setErr(e.message)); }, [id]);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", k); panel.current?.focus(); return () => removeEventListener("keydown", k); }, [onClose]);

  const send = async (body: Record<string, unknown>) => {
    setBusy(true); setErr("");
    try { take(await api(`/api/owner/leads/${id}`, { method: "PATCH", body })); onChange(); return true; }
    catch (e) { setErr((e as Error).message); return false; } finally { setBusy(false); }
  };
  const l = data?.lead;
  const dirty = !!(f && l && (Object.keys(f) as (keyof Lead)[]).some((k) => f[k] !== l[k]));
  const save = () => { if (!f || !l) return; const ch: Record<string, unknown> = {}; for (const k of Object.keys(f) as (keyof Lead)[]) if (f[k] !== l[k]) ch[k] = f[k]; return send(ch); };
  const set = (k: keyof Lead) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => f && setF({ ...f, [k]: e.target.value });
  const status = async (s: string) => {
    if (s === "do_not_contact" && !(await confirmBox("Mark as do not contact? Their contact details and unsent drafts are deleted, and the business is never added again.", { danger: true, ok: "Do not contact" }))) return;
    send({ status: s, ...(s === "lost" || s === "won" ? { follow_up_on: "" } : {}) });
  };
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => alertBox("Copied.")).catch(() => alertBox("Couldn't copy. Select the text and copy it instead."));

  return (
    <Overlay onClose={onClose}>
      <div className="ld-drawer" role="dialog" aria-modal="true" aria-label={l?.business_name ?? "Lead"} tabIndex={-1} ref={panel}>
        <div className="ld-drawer-head">
          <div><span className="label">{l ? `${l.segment === "B" ? "Individual host" : "Property manager"}${l.source ? ` · ${l.source}` : ""}` : "Lead"}</span><h2>{l?.business_name ?? "Loading…"}</h2></div>
          <button className="btn small" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {err && <p className="callout bad">{err}</p>}
        {l && f && data && (<>
          <div className="ld-stage">
            <select value={l.status} onChange={(e) => status(e.target.value)} disabled={busy} aria-label="Stage">{STATUS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
            {l.score !== null && <span className="ld-score">Score <b>{l.score}</b>{l.tier && <span className={`ld-tier t${l.tier}`}>{l.tier}</span>}</span>}
            <div className="row">
              {l.status !== "replied" && OPEN.includes(l.status) && <button className="btn small" disabled={busy} onClick={() => status("replied")}>They replied</button>}
              {l.status !== "demo" && OPEN.includes(l.status) && <button className="btn small" disabled={busy} onClick={() => status("demo")}>Demo booked</button>}
              {l.status !== "won" && <button className="btn small good" disabled={busy} onClick={() => status("won")}>Won</button>}
              {l.status !== "lost" && l.status !== "do_not_contact" && <button className="btn small" disabled={busy} onClick={() => status("lost")}>Lost</button>}
            </div>
          </div>

          {(l.next_step || l.pains) && <div className="callout ok small">{l.next_step && <div><b>Next step:</b> {l.next_step}</div>}{l.pains && <div><b>Why they might switch:</b> {l.pains}</div>}</div>}

          <section className="ld-sec">
            <h3>Drafts {data.drafts.length > 0 && <span className="muted small">· {data.drafts.length}</span>}</h3>
            {!data.drafts.length && <p className="muted small">No drafts. Ask the outreach-writer agent for this lead, then import again.</p>}
            {data.drafts.map((d) => {
              const why = d.kind.startsWith("email") ? blockedReason(l, d) : /^blocked/i.test(d.compliance) ? d.compliance : "";
              return (
                <details key={d.id} className="ld-draft" open={!d.sent_at && !why && d.kind === data.drafts.find((x) => !x.sent_at)?.kind}>
                  <summary><b>{KIND[d.kind] ?? d.kind}</b>{d.subject && <span className="muted"> · {d.subject}</span>}
                    {d.sent_at ? <span className="pill s-fixed">Sent {day(d.sent_at)}</span> : /^pass/i.test(d.compliance) ? <span className="pill s-fixed">Checked</span> : /^blocked/i.test(d.compliance) ? <span className="pill sev-emergency">Blocked</span> : <span className="pill sev-urgent">Not checked</span>}</summary>
                  {d.compliance && <p className="muted small">Compliance: {d.compliance}</p>}
                  <pre className="ld-body">{d.body}</pre>
                  <div className="row">
                    <button className="btn small" onClick={() => copy(d.subject ? `Subject: ${d.subject}\n\n${d.body}` : d.body)}>Copy</button>
                    {d.kind.startsWith("email") && !why && !d.sent_at && <a className="btn small" href={`mailto:${l.contact_email}?subject=${encodeURIComponent(d.subject)}&body=${encodeURIComponent(d.body)}`}>Open in email</a>}
                    {d.kind === "linkedin" && l.linkedin && <a className="btn small" href={l.linkedin} target="_blank" rel="noopener">Open LinkedIn</a>}
                    {!d.sent_at && !why && <button className="btn small primary" disabled={busy} onClick={() => send({ sentDraft: d.id })}>Mark sent</button>}
                  </div>
                  {why && !d.sent_at && <p className="callout small">Not ready to send: {why}</p>}
                </details>
              );
            })}
          </section>

          <section className="ld-sec">
            <h3>Details</h3>
            <div className="ld-form">
              <Field label="Business name"><input value={f.business_name} onChange={set("business_name")} /></Field>
              <Field label="Website"><input value={f.website} onChange={set("website")} placeholder="example.co.uk" /></Field>
              <Field label="Town"><input value={f.town} onChange={set("town")} /></Field>
              <Field label="Listings"><input type="number" min={0} value={f.listings ?? ""} onChange={(e) => setF({ ...f, listings: e.target.value === "" ? null : Number(e.target.value) })} /></Field>
              <Field label="Type"><select value={f.segment} onChange={set("segment")}><option value="A">Property manager</option><option value="B">Individual host</option></select></Field>
              <Field label="Where we found them"><input list="ld-sources" value={f.source} onChange={set("source")} /></Field>
              <Field label="Uses now"><input list="ld-comps" value={f.competitor} onChange={set("competitor")} /></Field>
              <Field label="How sure"><select value={f.competitor_confidence} onChange={set("competitor_confidence")}><option value="confirmed">Confirmed</option><option value="likely">Likely</option><option value="unknown">Not known</option></select></Field>
              <Field label="Legal form"><select value={f.legal_form} onChange={set("legal_form")}>{LEGAL.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Field>
              <Field label="Company number">{f.company_number
                ? <span className="row"><input value={f.company_number} onChange={set("company_number")} style={{ flex: 1 }} /><a className="small" href={`https://find-and-update.company-information.service.gov.uk/company/${encodeURIComponent(f.company_number)}`} target="_blank" rel="noopener">Check</a></span>
                : <input value={f.company_number} onChange={set("company_number")} />}</Field>
              <Field label="Contact name"><input value={f.contact_name} onChange={set("contact_name")} /></Field>
              <Field label="Role"><input value={f.contact_role} onChange={set("contact_role")} /></Field>
              <Field label="Email"><input type="email" value={f.contact_email} onChange={set("contact_email")} /></Field>
              <Field label="Phone"><input type="tel" value={f.contact_phone} onChange={set("contact_phone")} /></Field>
              <Field label="LinkedIn"><input value={f.linkedin} onChange={set("linkedin")} /></Field>
              <Field label="Follow up on"><input type="date" value={f.follow_up_on ?? ""} onChange={(e) => setF({ ...f, follow_up_on: e.target.value || null })} /></Field>
              <Field label="Working on it"><input value={f.owner_name} onChange={set("owner_name")} placeholder="Who owns this lead" /></Field>
              <Field label="Next step"><input value={f.next_step} onChange={set("next_step")} /></Field>
              <Field label="Where their contact details came from" wide><input value={f.contact_source} onChange={set("contact_source")} placeholder="e.g. Contact page on their website" /></Field>
              <Field label="Evidence of the tool they use" wide><textarea rows={2} value={f.competitor_evidence} onChange={set("competitor_evidence")} /></Field>
              <Field label="Why they might switch" wide><textarea rows={2} value={f.pains} onChange={set("pains")} /></Field>
              <Field label="Notes" wide><textarea rows={3} value={f.notes} onChange={set("notes")} /></Field>
            </div>
            {f.contact_phone && <p className="muted small">Before a sales call, check the number isn&apos;t on the TPS or CTPS.</p>}
            <div className="row ld-save">
              <button className="btn primary" disabled={!dirty || busy} onClick={save}>{busy ? "Saving…" : "Save changes"}</button>
              {dirty && <button className="btn" onClick={() => setF(l)}>Undo</button>}
              {f.website && <a className="btn small" href={/^https?:/.test(f.website) ? f.website : `https://${f.website}`} target="_blank" rel="noopener">Visit website</a>}
            </div>
          </section>

          <section className="ld-sec">
            <h3>Timeline</h3>
            <form className="row" onSubmit={async (e) => { e.preventDefault(); if (note.trim() && (await send({ note }))) setNote(""); }}>
              <input className="grow" placeholder="Add a note (call notes, what they said…)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
              <button className="btn small" disabled={!note.trim() || busy}>Add</button>
            </form>
            <ol className="ld-events">{data.events.map((e) => <li key={e.id} className={e.kind}><span className="muted small">{when(e.created_at)}{e.by_name ? ` · ${e.by_name}` : ""}</span><span>{e.text}</span></li>)}</ol>
          </section>

          <div className="row ld-danger">
            {l.status !== "do_not_contact" && <button className="btn small" onClick={() => status("do_not_contact")}>They asked not to be contacted</button>}
            <button className="btn small" onClick={async () => { if (await confirmBox(`Delete ${l.business_name} and its history? If they asked not to be contacted, use that button instead, so they're never added again.`, { danger: true, ok: "Delete" })) { await api(`/api/owner/leads/${id}`, { method: "DELETE" }); onDeleted(); } }}>Delete</button>
          </div>
        </>)}
        <datalist id="ld-sources">{SOURCES.map((s) => <option key={s} value={s} />)}</datalist>
        <datalist id="ld-comps">{COMPETITORS.map((s) => <option key={s} value={s} />)}</datalist>
      </div>
    </Overlay>
  );
}

function AddLead({ onClose, onAdded }: { onClose: () => void; onAdded: (id: string) => void }) {
  const [f, setF] = useState({ business_name: "", website: "", town: "", listings: "", segment: "A", source: "Samuel Leeds community", competitor: "", contact_name: "", contact_email: "", contact_source: "", legal_form: "unknown", notes: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Overlay onClose={onClose}>
      <form className="ld-drawer" role="dialog" aria-modal="true" aria-label="Add a lead" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr("");
        try { onAdded((await api<{ id: string }>("/api/owner/leads", { body: { lead: f } })).id); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
      }}>
        <div className="ld-drawer-head"><h2>Add a lead</h2><button type="button" className="btn small" onClick={onClose} aria-label="Close">✕</button></div>
        <div className="ld-form">
          <Field label="Business name"><input required autoFocus value={f.business_name} onChange={set("business_name")} /></Field>
          <Field label="Website"><input value={f.website} onChange={set("website")} placeholder="example.co.uk" /></Field>
          <Field label="Town"><input value={f.town} onChange={set("town")} /></Field>
          <Field label="Listings"><input type="number" min={0} value={f.listings} onChange={set("listings")} /></Field>
          <Field label="Type"><select value={f.segment} onChange={set("segment")}><option value="A">Property manager</option><option value="B">Individual host</option></select></Field>
          <Field label="Where we found them"><input list="ld-add-sources" value={f.source} onChange={set("source")} /></Field>
          <Field label="Uses now"><input list="ld-add-comps" value={f.competitor} onChange={set("competitor")} /></Field>
          <Field label="Legal form"><select value={f.legal_form} onChange={set("legal_form")}>{LEGAL.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Field>
          <Field label="Contact name"><input value={f.contact_name} onChange={set("contact_name")} /></Field>
          <Field label="Email"><input type="email" value={f.contact_email} onChange={set("contact_email")} /></Field>
          <Field label="Where the contact details came from" wide><input value={f.contact_source} onChange={set("contact_source")} placeholder="e.g. They gave me their card at a Samuel Leeds event" /></Field>
          <Field label="Notes" wide><textarea rows={3} value={f.notes} onChange={set("notes")} /></Field>
        </div>
        <p className="muted small">Only add contact details the business published or gave you. People you met in a community group or at an event can be contacted about what you discussed. Don&apos;t copy members&apos; details out of groups.</p>
        {err && <p className="callout bad">{err}</p>}
        <div className="row"><button className="btn primary" disabled={busy}>{busy ? "Adding…" : "Add lead"}</button><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
        <datalist id="ld-add-sources">{SOURCES.map((s) => <option key={s} value={s} />)}</datalist>
        <datalist id="ld-add-comps">{COMPETITORS.map((s) => <option key={s} value={s} />)}</datalist>
      </form>
    </Overlay>
  );
}

/** Reads CSV (quoted fields, commas and new lines inside quotes). */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  if (!head) return [];
  const keys = head.map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, "_"));
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

function Import({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [res, setRes] = useState<{ added: number; updated: number; skipped: string[] } | null>(null);
  const rows = useMemo(() => { try { return text.trim().startsWith("[") ? JSON.parse(text) as Record<string, unknown>[] : parseCsv(text); } catch { return []; } }, [text]);
  const go = async () => {
    setBusy(true); setErr("");
    try { setRes(await api("/api/owner/leads", { body: { leads: rows.map((r) => { const { id: _id, found_on: _f, ...rest } = r as Record<string, unknown>; void _id; void _f; return rest; }) } })); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Overlay onClose={onClose}>
      <div className="ld-drawer" role="dialog" aria-modal="true" aria-label="Import leads">
        <div className="ld-drawer-head"><h2>Import leads</h2><button className="btn small" onClick={onClose} aria-label="Close">✕</button></div>
        {res ? (<>
          <p className="callout ok">Added {res.added}, updated {res.updated}{res.skipped.length ? `, skipped ${res.skipped.length}` : ""}.</p>
          {res.skipped.length > 0 && <ul className="small">{res.skipped.map((s) => <li key={s}>{s}</li>)}</ul>}
          <button className="btn primary" onClick={onDone}>Done</button>
        </>) : (<>
          <p className="muted small">Choose the lead-gen team&apos;s <span className="mono">sales/leads/leads.csv</span>, any CSV with a <span className="mono">business_name</span> column, or paste a JSON list (leads can include their <span className="mono">drafts</span>). Leads with the same website are merged, and businesses marked do-not-contact are never re-added.</p>
          <input type="file" accept=".csv,.json,text/csv,application/json" onChange={async (e) => { const file = e.target.files?.[0]; if (file) setText(await file.text()); }} />
          <textarea rows={8} placeholder="…or paste CSV here" value={text} onChange={(e) => setText(e.target.value)} className="mono" />
          {text && <p className="small">{rows.length ? `${rows.length} lead${rows.length === 1 ? "" : "s"} found.` : "No leads found. Check the first row is the column names."}</p>}
          {err && <p className="callout bad">{err}</p>}
          <div className="row"><button className="btn primary" disabled={!rows.length || busy} onClick={go}>{busy ? "Importing…" : `Import ${rows.length || ""}`}</button><button className="btn" onClick={onClose}>Cancel</button></div>
        </>)}
      </div>
    </Overlay>
  );
}

function exportCsv(leads: Lead[]) {
  const esc = (v: unknown) => { const s = v == null ? "" : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [CSV_COLS.join(","), ...leads.map((l) => CSV_COLS.map((k) => esc(k === "found_on" ? l.created_at.slice(0, 10) : (l as unknown as Record<string, unknown>)[k])).join(","))];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
  a.download = `trustihost-leads-${today()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
