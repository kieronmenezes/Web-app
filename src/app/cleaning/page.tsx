"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import StaffGate, { type Me } from "@/components/StaffGate";
import { api, ago, poll } from "@/components/client";
import CleaningTeam from "./CleaningTeam";
import { Ring } from "./ui";
import PushPrompt from "@/components/PushPrompt";

type Clean = { id: string; property_id: string; property: string; scheduled_date: string; due_date: string | null; status: string; cleaner: string | null; cleaner_id: string | null;
  host_notes: string | null; guests: number | null; nights: number | null; guest_name: string | null; auto_key: string | null; checkout_time: string | null; checkin_time: string | null; finished_at: string | null; started_at: string | null;
  tasks: number; tasks_done: number; restock: number; ghost_score: number | null; ghost_checks: number };
type Person = { id: string; name: string; is_cleaner: boolean; cleaning_only: boolean };
type Board = { cleans: Clean[]; properties: { id: string; name: string }[]; team: Person[] };
/** A cleaner's own cleans, across every host they work for. */
type Mine = { hosts: { as: string; host: string }[]; cleans: (Clean & { as: string; host: string })[] };

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const nice = (s: string) => new Date(s + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const long = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
const pct = (c: Clean) => c.status === "done" ? 100 : c.tasks ? Math.round((c.tasks_done / c.tasks) * 100) : 0;
const mins = (from: string, to?: string | null) => Math.max(1, Math.round(((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 60000));
const hm = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`);
const lane = (c: Clean) => (c.status === "done" ? "ready" : c.status === "in_progress" ? "now" : "todo");

function nextGuests(c: Clean, today: string) {
  if (!c.due_date) return "No next booking";
  if (c.due_date <= c.scheduled_date) return c.due_date === today ? "Guests arrive today" : "Same-day turnover";
  return `Next guests ${nice(c.due_date)}`;
}

export default function CleaningPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide ios cl">{me.is_admin ? <HostBoard me={me} /> : <CleanerToday me={me} />}</div></main>}</StaffGate>;
}

/* ---------------- Host: live board ---------------- */

/** Board filters: which cleaners ("none" = unassigned) and which listing. Empty = everyone / every listing. */
type Filters = { cleaners: string[]; propertyId: string };
type View = { id: string; name: string; filters: Filters; pinned: boolean };
const NO_FILTER: Filters = { cleaners: [], propertyId: "" };
const sameFilters = (a: Filters, b: Filters) => a.propertyId === b.propertyId && a.cleaners.length === b.cleaners.length && a.cleaners.every((x) => b.cleaners.includes(x));
const matches = (c: Clean, f: Filters) =>
  (!f.propertyId || c.property_id === f.propertyId) && (!f.cleaners.length || f.cleaners.includes(c.cleaner_id ?? "none"));

/** "Out 10:00 · In 15:00 · 4 guests" for a clean's row. */
function times(c: Clean) {
  return [c.checkout_time ? `Out ${c.checkout_time}` : "", c.checkin_time ? `In ${c.checkin_time}` : "", c.guests ? `${c.guests} guest${c.guests === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
}

function HostBoard({ me }: { me: Me }) {
  const [tab, setTab] = useState<"live" | "past">("live");
  const [today, setToday] = useState<Board | null>(null);
  const [open, setOpen] = useState<Board | null>(null);
  const [past, setPast] = useState<Board | null>(null);
  const [err, setErr] = useState("");
  const [sheet, setSheet] = useState<"" | "add" | "team" | "morning">("");
  const [filters, setFilters] = useState<Filters>(NO_FILTER);
  const [views, setViews] = useState<View[] | null>(null);
  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api<Board>("/api/cleaning/cleans?view=today"), api<Board>("/api/cleaning/cleans?view=open")]);
      setToday(a); setOpen(b); setErr("");
    } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { load(); return poll(load, 20000); }, [load]);
  useEffect(() => { if (tab === "past" && !past) api<Board>("/api/cleaning/cleans?view=past").then(setPast).catch((e) => setErr(e.message)); }, [tab, past]);
  const loadViews = useCallback(async (applyPinned = false) => {
    try {
      const { views: v } = await api<{ views: View[] }>("/api/cleaning/views");
      setViews(v);
      const pin = v.find((x) => x.pinned);
      if (applyPinned && pin) setFilters({ cleaners: pin.filters.cleaners ?? [], propertyId: pin.filters.propertyId ?? "" });
    } catch { setViews([]); }
  }, []);
  // Open on the pinned view, if there is one.
  useEffect(() => { loadViews(true); }, [loadViews]);

  const t = iso(new Date());
  // Earlier cleans that were never started belong in Past cleans, not on today's board.
  const missed = (today?.cleans ?? []).filter((c) => c.status === "scheduled" && c.scheduled_date < t);
  const allLive = (today?.cleans ?? []).filter((c) => !missed.includes(c));
  const live = allLive.filter((c) => matches(c, filters));
  const lanes = { todo: live.filter((c) => lane(c) === "todo"), now: live.filter((c) => lane(c) === "now"), ready: live.filter((c) => lane(c) === "ready") };
  const upcoming = (open?.cleans ?? []).filter((c) => c.scheduled_date > t && matches(c, filters));
  const unassigned = [...live, ...upcoming].filter((c) => !c.cleaner_id && c.status !== "done").length;
  // Only actual cleaners (people marked as a cleaner, and cleaning companies) are offered for cleans; anyone else
  // still shows if a clean is already assigned to them, so it doesn't look unassigned.
  const assigned = new Set([...(today?.cleans ?? []), ...(open?.cleans ?? [])].map((c) => c.cleaner_id).filter(Boolean));
  const team = (today?.team ?? []).filter((p) => p.is_cleaner || p.cleaning_only || assigned.has(p.id));
  const properties = open?.properties ?? today?.properties ?? [];
  const pastCleans = [...missed, ...(past?.cleans ?? [])].filter((c) => matches(c, filters));
  const filtered = filters.cleaners.length > 0 || !!filters.propertyId;
  const current = views?.find((v) => sameFilters({ cleaners: v.filters.cleaners ?? [], propertyId: v.filters.propertyId ?? "" }, filters));

  // Upcoming cleans grouped by day, so one cleaner's schedule reads like a diary.
  const days: [string, Clean[]][] = [];
  for (const c of upcoming) { const d = days.find(([k]) => k === c.scheduled_date); if (d) d[1].push(c); else days.push([c.scheduled_date, [c]]); }

  async function assign(id: string, cleanerId: string) {
    try { await api(`/api/cleaning/cleans/${id}`, { method: "PATCH", body: { cleanerId: cleanerId || null } }); load(); } catch (e) { setErr((e as Error).message); }
  }

  return (<>
    <PushPrompt text="Get a pop-up when a clean needs a cleaner, a cleaner messages you or a home is guest ready." />
    <div className="cl-head">
      <div className="grow">
        <span className="label">Cleaning Portal · {long(new Date())}</span>
        <h1>{tab === "past" ? "Past cleans" : "Today\u2019s turnovers"}</h1>
      </div>
      <div className="cl-actions">
        <Link className="ios-btn ghost" href="/cleaning/invoices">Invoices</Link>
        <button className="ios-btn ghost" onClick={() => setSheet(sheet === "morning" ? "" : "morning")}>📱 Morning text</button>
        <button className="ios-btn ghost" onClick={() => setSheet(sheet === "team" ? "" : "team")}>Cleaning team</button>
        <Link className="ios-btn ghost" href="/cleaning/setup">Rooms &amp; checklists</Link>
        <button className="ios-btn" onClick={() => setSheet(sheet === "add" ? "" : "add")}>+ Add a clean</button>
      </div>
    </div>

    {sheet === "morning" && <MorningText onClose={() => setSheet("")} />}
    {sheet === "team" && <CleaningTeam me={me} onClose={() => { setSheet(""); load(); }} />}
    {sheet === "add" && open && <AddClean props={open.properties} team={team} onDone={() => { setSheet(""); load(); }} />}
    {err && <p className="callout">{err}</p>}

    <div className="ios-seg" role="group" aria-label="Show" style={{ alignSelf: "flex-start" }}>
      <button aria-pressed={tab === "live"} onClick={() => setTab("live")}>Today &amp; upcoming</button>
      <button aria-pressed={tab === "past"} onClick={() => setTab("past")}>Past cleans{missed.length ? ` · ${missed.length} not finished` : ""}</button>
    </div>

    <FilterBar team={team} properties={properties} filters={filters} setFilters={setFilters} views={views ?? []} current={current}
      onViewsChanged={() => loadViews()} onError={setErr} />

    {tab === "live" && (<>
      <div className="cl-stats" role="group" aria-label="Today at a glance">
        <div className="cl-stat todo"><b>{today ? lanes.todo.length : "–"}</b><span>To start</span></div>
        <div className="cl-stat now"><b>{today ? lanes.now.length : "–"}</b><span>Cleaning now</span></div>
        <div className="cl-stat ready"><b>{today ? lanes.ready.length : "–"}</b><span>Guest ready</span></div>
        <div className={`cl-stat ${unassigned ? "warn" : ""}`}><b>{today ? unassigned : "–"}</b><span>Unassigned · 30 days</span></div>
      </div>

      {today && live.length === 0 && <div className="cl-empty"><b>{filtered ? "No turnovers today for this view" : "No turnovers today"}</b><span>{filtered ? "Change the filter above to see other cleaners or listings." : "Cleans appear automatically for every check-out in the Channel Manager."}</span></div>}
      {live.length > 0 && (
        <div className="cl-board">
          {([["todo", "To start"], ["now", "Cleaning now"], ["ready", "Guest ready"]] as const).map(([k, label]) => (
            <section key={k} className={`cl-lane ${k}`} aria-label={label}>
              <h3><i />{label} <span>{lanes[k].length}</span></h3>
              {lanes[k].map((c) => <BoardCard key={c.id} c={c} today={t} team={team} onAssign={assign} />)}
              {lanes[k].length === 0 && <p className="muted small cl-none">{k === "ready" ? "Today\u2019s finished cleans land here." : "Nothing here."}</p>}
            </section>
          ))}
        </div>
      )}
      <section className="field" style={{ gap: 10 }}>
        <h2>Coming up</h2>
        {open && upcoming.length === 0 && <p className="muted small">{filtered ? "Nothing coming up for this view in the next 30 days." : "Nothing else in the next 30 days."}</p>}
        {days.map(([d, list]) => (
          <div key={d} className="cl-day">
            <h4 className="cl-day-h">{d === iso(new Date(Date.now() + 86400000)) ? "Tomorrow" : nice(d)} <span>{list.length} clean{list.length === 1 ? "" : "s"}</span></h4>
            <div className="ios-group">{list.map((c) => (
              <div key={c.id} className="ios-cell cl-row">
                <Link href={`/cleaning/${c.id}`} className="cl-row-main">
                  <span className="cl-time">{c.checkout_time ?? "—"}</span>
                  <span className="grow"><b>{c.property}</b><span className="muted small">{[times(c), nextGuests(c, t)].filter(Boolean).join(" · ")}</span></span>
                </Link>
                <CleanerPick c={c} team={team} onAssign={assign} />
              </div>
            ))}</div>
          </div>
        ))}
      </section>
    </>)}

    {tab === "past" && (
      !past ? <p className="muted">Loading…</p> : pastCleans.length === 0 ? <div className="cl-empty"><b>{filtered ? "No past cleans for this view" : "No past cleans yet"}</b></div> : (
        <div className="ios-group">{pastCleans.map((c) => (
          <Link key={c.id} href={`/cleaning/${c.id}`} className="ios-cell cl-row-main">
            {c.status === "done" ? <span className="cl-tick" aria-hidden="true">✓</span> : <span className="cl-tick miss" aria-hidden="true">!</span>}
            <span className="grow"><b>{c.property}</b><span className="muted small">{c.cleaner ?? (c.status === "done" ? "Unknown" : "No cleaner")} · {nice(c.scheduled_date)}{c.started_at && c.finished_at ? ` · ${hm(mins(c.started_at, c.finished_at))}` : ""}{c.guests ? ` · ${c.guests} guests` : ""}</span></span>
            {c.ghost_score !== null && <span className={`ios-pill ${c.ghost_score >= 80 ? "st-fixed" : "amber"}`}>{c.ghost_score}% match</span>}
            {c.restock > 0 && <span className="ios-pill amber">{c.restock} restock</span>}
            {c.status !== "done" && <span className="ios-pill red">Not finished</span>}
          </Link>
        ))}</div>
      )
    )}
  </>);
}

/** Filter by cleaner(s) and listing, and save / pin the combination as a view. */
function FilterBar({ team, properties, filters, setFilters, views, current, onViewsChanged, onError }: {
  team: Person[]; properties: { id: string; name: string }[]; filters: Filters; setFilters: (f: Filters) => void;
  views: View[]; current: View | undefined; onViewsChanged: () => void; onError: (m: string) => void;
}) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [pin, setPin] = useState(true);
  const [busy, setBusy] = useState(false);
  const filtered = filters.cleaners.length > 0 || !!filters.propertyId;
  const toggle = (id: string) => setFilters({ ...filters, cleaners: filters.cleaners.includes(id) ? filters.cleaners.filter((x) => x !== id) : [...filters.cleaners, id] });
  const people = [...team.map((p) => ({ id: p.id, name: p.name })), { id: "none", name: "Unassigned" }];

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try { await fn(); onViewsChanged(); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  }
  const save = () => run(async () => { await api("/api/cleaning/views", { body: { name, filters, pinned: pin } }); setNaming(false); setName(""); });
  const togglePin = (v: View) => run(() => api("/api/cleaning/views", { method: "PATCH", body: { id: v.id, pinned: !v.pinned } }));
  const remove = (v: View) => run(() => api(`/api/cleaning/views?id=${v.id}`, { method: "DELETE" }));

  return (
    <section className="ios-card cl-filters" aria-label="Filter cleans">
      {views.length > 0 && (
        <div className="cl-views">
          <span className="label">Saved views</span>
          <div className="cl-hosts" role="group" aria-label="Saved views">
            <button className={!filtered ? "on" : ""} aria-pressed={!filtered} onClick={() => setFilters(NO_FILTER)}>Everything</button>
            {views.map((v) => (
              <span key={v.id} className={`cl-view${current?.id === v.id ? " on" : ""}`}>
                <button className={current?.id === v.id ? "on" : ""} aria-pressed={current?.id === v.id} onClick={() => setFilters({ cleaners: v.filters.cleaners ?? [], propertyId: v.filters.propertyId ?? "" })}>{v.pinned ? "📌 " : ""}{v.name}</button>
              </span>
            ))}
          </div>
          {current && (
            <div className="row cl-view-actions">
              <button className="ios-btn ghost small" disabled={busy} onClick={() => togglePin(current)}>{current.pinned ? "Unpin" : "📌 Pin as my default view"}</button>
              <button className="ios-btn ghost small" disabled={busy} onClick={() => remove(current)}>Delete view</button>
            </div>
          )}
        </div>
      )}

      <div className="cl-views">
        <span className="label">Cleaners</span>
        <div className="cl-hosts" role="group" aria-label="Show cleans for">
          <button className={!filters.cleaners.length ? "on" : ""} aria-pressed={!filters.cleaners.length} onClick={() => setFilters({ ...filters, cleaners: [] })}>All cleaners</button>
          {people.map((p) => <button key={p.id} className={filters.cleaners.includes(p.id) ? "on" : ""} aria-pressed={filters.cleaners.includes(p.id)} onClick={() => toggle(p.id)}>{p.name}</button>)}
        </div>
      </div>

      <div className="row" style={{ alignItems: "flex-end" }}>
        <div className="field grow" style={{ minWidth: 180 }}>
          <label htmlFor="cl-f-p">Listing</label>
          <select id="cl-f-p" value={filters.propertyId} onChange={(e) => setFilters({ ...filters, propertyId: e.target.value })}>
            <option value="">All listings</option>
            {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        {filtered && <button className="ios-btn ghost" onClick={() => setFilters(NO_FILTER)}>Clear</button>}
        {filtered && !current && !naming && <button className="ios-btn ghost" onClick={() => setNaming(true)}>Save this view</button>}
      </div>

      {naming && (
        <form className="row" style={{ alignItems: "flex-end" }} onSubmit={(e) => { e.preventDefault(); if (name.trim()) save(); }}>
          <div className="field grow" style={{ minWidth: 180 }}><label htmlFor="cl-f-n">View name</label><input id="cl-f-n" type="text" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Maria's schedule" autoFocus /></div>
          <label className="cl-pin-check"><input type="checkbox" checked={pin} onChange={(e) => setPin(e.target.checked)} /> Pin as my default</label>
          <button className="ios-btn" disabled={busy || !name.trim()}>{busy ? "Saving…" : "Save"}</button>
          <button type="button" className="ios-btn ghost" onClick={() => setNaming(false)}>Cancel</button>
        </form>
      )}
    </section>
  );
}

function CleanerPick({ c, team, onAssign }: { c: Clean; team: Person[]; onAssign: (id: string, cleanerId: string) => void }) {
  if (c.status === "done") return <span className="muted small">{c.cleaner ?? ""}</span>;
  return (
    <select className={`ios-select cl-pick${c.cleaner_id ? "" : " none"}`} aria-label={`Cleaner for ${c.property}`} value={c.cleaner_id ?? ""} onChange={(e) => onAssign(c.id, e.target.value)}>
      <option value="">Assign cleaner…</option>
      {team.map((p) => <option key={p.id} value={p.id}>{p.name}{p.cleaning_only ? " · cleaning company" : p.is_cleaner ? "" : " · team"}</option>)}
    </select>
  );
}

function BoardCard({ c, today, team, onAssign }: { c: Clean; today: string; team: Person[]; onAssign: (id: string, cleanerId: string) => void }) {
  const p = pct(c);
  const urgent = c.status !== "done" && c.due_date !== null && c.due_date <= today;
  const late = c.status !== "done" && c.scheduled_date < today;
  return (
    <article className={`cl-card${urgent ? " urgent" : ""}`}>
      <Link href={`/cleaning/${c.id}`} className="cl-card-link">
        <div className="cl-card-top"><b>{c.property}</b><span className={`cl-due${late ? " late" : ""}`}>{c.scheduled_date === today ? "Today" : nice(c.scheduled_date)}</span>{late ? <span className="ios-pill red">Overdue</span> : urgent ? <span className="ios-pill amber">Guests today</span> : null}</div>
        <span className="muted small">{c.status === "done" ? `Guest ready ${c.finished_at ? ago(c.finished_at) : ""}` : c.status === "in_progress" && c.started_at ? `Started ${ago(c.started_at)} · ${hm(mins(c.started_at))}` : [times(c), nextGuests(c, today)].filter(Boolean).join(" · ")}</span>
        {c.status !== "scheduled" && <div className="cl-bar" aria-label={`${p}% done`}><span style={{ width: `${p}%` }} /></div>}
        <div className="cl-flags">
          {c.status === "in_progress" && <span className="ios-pill plain">{c.tasks_done}/{c.tasks} tasks</span>}
          {c.ghost_score !== null && <span className={`ios-pill ${c.ghost_score >= 80 ? "st-fixed" : "amber"}`}>Ghost Frame {c.ghost_score}%</span>}
          {c.ghost_checks > 0 && c.status !== "done" && <span className="ios-pill amber">{c.ghost_checks} room{c.ghost_checks === 1 ? "" : "s"} to recheck</span>}
          {c.restock > 0 && <span className="ios-pill amber">{c.restock} to restock</span>}
          {c.host_notes && <span className="ios-pill plain">📝 Your notes</span>}
        </div>
      </Link>
      <CleanerPick c={c} team={team} onAssign={onAssign} />
    </article>
  );
}

/** Half-hour slots from 06:00 to 23:30 for the check-in / check-out pickers. */
const TIMES = Array.from({ length: 36 }, (_, i) => { const m = 360 + i * 30; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${m % 60 ? "30" : "00"}`; });
const GUESTS = Array.from({ length: 20 }, (_, i) => i + 1);

function AddClean({ props, team, onDone }: { props: { id: string; name: string }[]; team: Person[]; onDone: () => void }) {
  const [f, setF] = useState({ propertyId: props[0]?.id ?? "", date: iso(new Date()), dueDate: "", notes: "", cleanerId: "", guests: "", checkoutTime: "10:00", checkinTime: "15:00" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <form className="ios-card cl-sheet" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(""); try { await api("/api/cleaning/cleans", { body: f }); onDone(); } catch (x) { setErr((x as Error).message); setBusy(false); } }}>
      <h3>Add a clean</h3>
      <p className="muted small">For deep cleans, mid-stay cleans or bookings the Channel Manager doesn&apos;t know about.</p>
      <div className="row">
        <div className="field grow"><label htmlFor="ac-p">Listing</label><select id="ac-p" value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value })}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div className="field grow"><label htmlFor="ac-c">Cleaner</label><select id="ac-c" value={f.cleanerId} onChange={(e) => setF({ ...f, cleanerId: e.target.value })}><option value="">Assign later</option>{team.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
      </div>
      <div className="row">
        <div className="field" style={{ flex: "1 1 150px" }}><label htmlFor="ac-d">Clean on</label><input id="ac-d" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
        <div className="field" style={{ flex: "1 1 150px" }}><label htmlFor="ac-n">Next guests arrive <span className="muted">(optional)</span></label><input id="ac-n" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></div>
      </div>
      <div className="row">
        <div className="field" style={{ flex: "1 1 120px" }}><label htmlFor="ac-o">Check-out time</label><select id="ac-o" value={f.checkoutTime} onChange={(e) => setF({ ...f, checkoutTime: e.target.value })}><option value="">Not set</option>{TIMES.map((x) => <option key={x} value={x}>{x}</option>)}</select></div>
        <div className="field" style={{ flex: "1 1 120px" }}><label htmlFor="ac-i">Check-in time</label><select id="ac-i" value={f.checkinTime} onChange={(e) => setF({ ...f, checkinTime: e.target.value })}><option value="">Not set</option>{TIMES.map((x) => <option key={x} value={x}>{x}</option>)}</select></div>
        <div className="field" style={{ flex: "1 1 120px" }}><label htmlFor="ac-g">Guests checking in</label><select id="ac-g" value={f.guests} onChange={(e) => setF({ ...f, guests: e.target.value })}><option value="">Not sure yet</option>{GUESTS.map((n) => <option key={n} value={n}>{n} guest{n === 1 ? "" : "s"}</option>)}</select></div>
      </div>
      <div className="field"><label htmlFor="ac-t">Notes for the cleaner</label><input id="ac-t" type="text" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. Deep clean: oven and inside windows" /></div>
      {err && <p className="callout">{err}</p>}
      <div className="row"><button className="ios-btn" disabled={busy || !f.propertyId}>{busy ? "Adding…" : "Add clean"}</button><button type="button" className="ios-btn ghost" onClick={onDone}>Cancel</button></div>
    </form>
  );
}

/* ---------------- Cleaner: today ---------------- */

function CleanerToday({ me }: { me: Me }) {
  const [today, setToday] = useState<Mine | null>(null);
  const [open, setOpen] = useState<Mine | null>(null);
  const [err, setErr] = useState("");
  const [only, setOnly] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      // Cleaning-only logins see every host they clean for; a host's own team member just sees this host.
      const get = async (view: string): Promise<Mine> => me.cleaning_only ? api<Mine>(`/api/cleaning/mine?view=${view}`)
        : api<Board>(`/api/cleaning/cleans?view=${view}&mine=1`).then((b) => ({ hosts: [], cleans: b.cleans.map((c) => ({ ...c, as: me.id, host: me.account_name })) }));
      const [a, b] = await Promise.all([get("today"), get("open")]);
      setToday(a); setOpen(b); setErr("");
    } catch (e) { setErr((e as Error).message); }
  }, [me]);
  const hosts = today?.hosts ?? [];
  const many = hosts.length > 1;
  const pick = <T extends { as: string }>(xs: T[]) => (only ? xs.filter((x) => x.as === only) : xs);
  const go = (c: { id: string; as: string }) => `/cleaning/${c.id}${c.as !== me.id ? `?as=${c.as}` : ""}`;
  useEffect(() => { load(); return poll(load, 30000); }, [load]);
  const t = iso(new Date());
  const h = new Date().getHours();
  const hello = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  const jobs = pick(today?.cleans ?? []);
  const left = jobs.filter((c) => c.status !== "done").length;
  const upcoming = pick(open?.cleans ?? []).filter((c) => c.scheduled_date > t);

  return (<>
    <div className="cl-head">
      <div className="grow">
        <span className="label">{long(new Date())}</span>
        <h1>{hello}, {me.cleaning_only ? me.name : me.name.split(" ")[0]}</h1>
        <p className="muted">{!today ? "Loading your day…" : jobs.length === 0 ? "No cleans today. Enjoy the break." : left === 0 ? "All done for today. Every listing is guest ready ✓" : `${left} clean${left === 1 ? "" : "s"} to do today`}{many && !only ? ` for ${hosts.length} hosts` : ""}</p>
      </div>
    </div>
    {many && <div className="cl-hosts" role="group" aria-label="Show cleans for">
      <button className={!only ? "on" : ""} aria-pressed={!only} onClick={() => setOnly(null)}>All hosts</button>
      {hosts.map((h) => <button key={h.as} className={only === h.as ? "on" : ""} aria-pressed={only === h.as} onClick={() => setOnly(h.as)}>{h.host}</button>)}
    </div>}
    {err && <p className="callout">{err}</p>}

    <div className="cl-jobs">
      {jobs.map((c) => {
        const p = pct(c);
        return (
          <Link key={c.id} href={go(c)} className={`cl-job ${lane(c)}`}>
            <Ring p={p} done={c.status === "done"} />
            <span className="grow">
              {many && <span className="cl-host">{c.host}</span>}
              <b>{c.property}</b>
              <span className="small">{c.status === "done" ? "Guest ready ✓" : c.status === "in_progress" ? `In progress · ${c.tasks_done}/${c.tasks} tasks` : [times(c), nextGuests(c, t)].filter(Boolean).join(" · ")}</span>
              {c.host_notes && c.status !== "done" && <span className="small cl-note">📝 {c.host_notes}</span>}
            </span>
            <span className="cl-go">{c.status === "done" ? "View" : c.status === "in_progress" ? "Continue" : "Start"}</span>
          </Link>
        );
      })}
    </div>

    {upcoming.length > 0 && (
      <section className="field" style={{ gap: 10 }}>
        <h2>Coming up</h2>
        <div className="ios-group">{upcoming.map((c) => (
          <Link key={c.id} href={go(c)} className="ios-cell cl-row-main">
            <span className="cl-date"><small>{nice(c.scheduled_date).split(" ")[0]}</small>{nice(c.scheduled_date).split(" ")[1]}</span>
            <span className="grow"><b>{c.property}</b><span className="muted small">{many ? `${c.host} · ` : ""}{[times(c), nextGuests(c, t)].filter(Boolean).join(" · ")}</span></span>
            <span className="find-go" aria-hidden="true">›</span>
          </Link>
        ))}</div>
      </section>
    )}
    {me.cleaning_only && <p className="muted small" style={{ textAlign: "center" }}>Signed in as {me.name} · <Link href="/cleaning/invoices">Invoices</Link> · <Link href="/cleaning/account">My account</Link></p>}
  </>);
}

/** Your morning text with the day's cleaning schedule: on/off, what time, and a test. */
function MorningText({ onClose }: { onClose: () => void }) {
  const [d, setD] = useState<{ on: boolean; time: string; phone: string; ready: boolean; times: string[] } | null>(null);
  const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<NonNullable<typeof d>>("/api/cleaning/morning-text").then(setD).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  async function save(on: boolean, time: string) {
    setBusy(true); setErr(""); setMsg("");
    try { await api("/api/cleaning/morning-text", { body: { on, time } }); await load(); setMsg(on ? `Done. You'll get a text at ${time} every morning.` : "Morning texts are off."); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function test() {
    setBusy(true); setErr(""); setMsg("");
    try { await api("/api/cleaning/morning-text", { body: { test: true } }); setMsg("Sent. Check your phone."); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <section className="ios-card cl-morning" aria-label="Morning text">
      <div className="row" style={{ alignItems: "baseline" }}><h2 className="grow" style={{ margin: 0 }}>📱 Morning cleaning text</h2><button className="ios-btn ghost" onClick={onClose}>Close</button></div>
      <p className="muted small">Each morning we text you today&rsquo;s cleans: each home with check-out and check-in times, guests and cleaner, anything that still needs a cleaner, cleans not finished from earlier, and how many are tomorrow.</p>
      {!d ? <span className="spin" /> : <>
        {!d.ready && <p className="callout small">Texts aren&rsquo;t switched on for TrustiHost yet, so nothing can be sent.</p>}
        {!d.phone
          ? <p className="callout small">Add your mobile number first: <Link href="/staff/account">Account → Mobile for job texts</Link>.</p>
          : <p className="small">Sent to <b>{d.phone}</b> · <Link href="/staff/account">change</Link></p>}
        <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <label className="small">Time
            <select value={d.time} disabled={busy} onChange={(e) => (d.on ? save(true, e.target.value) : setD({ ...d, time: e.target.value }))}>
              {d.times.map((t) => <option key={t} value={t}>{t}</option>)}
            </select></label>
          <button className={`ios-btn${d.on ? " ghost" : ""}`} disabled={busy || !d.phone} onClick={() => save(!d.on, d.time)}>{d.on ? "Turn off" : "Text me every morning"}</button>
          <button className="ios-btn ghost" disabled={busy || !d.phone || !d.ready} onClick={test}>Send a test now</button>
        </div>
        {d.on && <p className="small" style={{ color: "#6062e8", fontWeight: 700 }}>✓ On: every morning at {d.time} (UK time).</p>}
      </>}
      {msg && <p className="small" role="status">{msg}</p>}
      {err && <p className="callout small">{err}</p>}
    </section>
  );
}
