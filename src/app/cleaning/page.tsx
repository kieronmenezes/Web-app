"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import StaffGate, { type Me } from "@/components/StaffGate";
import { api, ago, poll } from "@/components/client";
import CleaningTeam from "./CleaningTeam";
import { Ring } from "./ui";
import PushPrompt from "@/components/PushPrompt";

type Clean = { id: string; property_id: string; property: string; scheduled_date: string; due_date: string | null; status: string; cleaner: string | null; cleaner_id: string | null;
  host_notes: string | null; guests: number | null; nights: number | null; guest_name: string | null; auto_key: string | null; finished_at: string | null; started_at: string | null;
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

function HostBoard({ me }: { me: Me }) {
  const [tab, setTab] = useState<"live" | "done">("live");
  const [today, setToday] = useState<Board | null>(null);
  const [open, setOpen] = useState<Board | null>(null);
  const [done, setDone] = useState<Board | null>(null);
  const [err, setErr] = useState("");
  const [sheet, setSheet] = useState<"" | "add" | "team">("");
  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api<Board>("/api/cleaning/cleans?view=today"), api<Board>("/api/cleaning/cleans?view=open")]);
      setToday(a); setOpen(b); setErr("");
    } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { load(); return poll(load, 20000); }, [load]);
  useEffect(() => { if (tab === "done" && !done) api<Board>("/api/cleaning/cleans?view=done").then(setDone).catch((e) => setErr(e.message)); }, [tab, done]);

  const t = iso(new Date());
  const live = today?.cleans ?? [];
  const lanes = { todo: live.filter((c) => lane(c) === "todo"), now: live.filter((c) => lane(c) === "now"), ready: live.filter((c) => lane(c) === "ready") };
  const upcoming = (open?.cleans ?? []).filter((c) => c.scheduled_date > t);
  const unassigned = [...live, ...upcoming].filter((c) => !c.cleaner_id && c.status !== "done").length;
  const team = today?.team ?? [];

  async function assign(id: string, cleanerId: string) {
    try { await api(`/api/cleaning/cleans/${id}`, { method: "PATCH", body: { cleanerId: cleanerId || null } }); load(); } catch (e) { setErr((e as Error).message); }
  }

  return (<>
    <PushPrompt text="Get a pop-up when a clean needs a cleaner, a cleaner messages you or a home is guest ready." />
    <div className="cl-head">
      <div className="grow">
        <span className="label">Cleaning Portal · {long(new Date())}</span>
        <h1>Today&apos;s turnovers</h1>
      </div>
      <div className="cl-actions">
        <Link className="ios-btn ghost" href="/cleaning/invoices">Invoices</Link>
        <button className="ios-btn ghost" onClick={() => setSheet(sheet === "team" ? "" : "team")}>Cleaning team</button>
        <Link className="ios-btn ghost" href="/cleaning/setup">Rooms &amp; checklists</Link>
        <button className="ios-btn" onClick={() => setSheet(sheet === "add" ? "" : "add")}>+ Add a clean</button>
      </div>
    </div>

    {sheet === "team" && <CleaningTeam me={me} onClose={() => { setSheet(""); load(); }} />}
    {sheet === "add" && open && <AddClean props={open.properties} team={team} onDone={() => { setSheet(""); load(); }} />}
    {err && <p className="callout">{err}</p>}

    <div className="cl-stats" role="group" aria-label="Today at a glance">
      <div className="cl-stat todo"><b>{today ? lanes.todo.length : "–"}</b><span>To start</span></div>
      <div className="cl-stat now"><b>{today ? lanes.now.length : "–"}</b><span>Cleaning now</span></div>
      <div className="cl-stat ready"><b>{today ? lanes.ready.length : "–"}</b><span>Guest ready</span></div>
      <div className={`cl-stat ${unassigned ? "warn" : ""}`}><b>{today ? unassigned : "–"}</b><span>Unassigned · 30 days</span></div>
    </div>

    <div className="ios-seg" role="group" aria-label="Show" style={{ alignSelf: "flex-start" }}>
      <button aria-pressed={tab === "live"} onClick={() => setTab("live")}>Live</button>
      <button aria-pressed={tab === "done"} onClick={() => setTab("done")}>Finished</button>
    </div>

    {tab === "live" && (<>
      {today && live.length === 0 && <div className="cl-empty"><b>No turnovers today</b><span>Cleans appear automatically for every check-out in the Channel Manager.</span></div>}
      {live.length > 0 && (
        <div className="cl-board">
          {([["todo", "To start"], ["now", "Cleaning now"], ["ready", "Guest ready"]] as const).map(([k, label]) => (
            <section key={k} className={`cl-lane ${k}`} aria-label={label}>
              <h3><i />{label} <span>{lanes[k].length}</span></h3>
              {lanes[k].map((c) => <BoardCard key={c.id} c={c} today={t} team={team} onAssign={assign} />)}
              {lanes[k].length === 0 && <p className="muted small cl-none">{k === "ready" ? "Finished cleans land here." : "Nothing here."}</p>}
            </section>
          ))}
        </div>
      )}
      <section className="field" style={{ gap: 10 }}>
        <h2>Coming up</h2>
        {open && upcoming.length === 0 && <p className="muted small">Nothing else in the next 30 days.</p>}
        {upcoming.length > 0 && <div className="ios-group">{upcoming.map((c) => (
          <div key={c.id} className="ios-cell cl-row">
            <Link href={`/cleaning/${c.id}`} className="cl-row-main">
              <span className="cl-date"><small>{nice(c.scheduled_date).split(" ")[0]}</small>{nice(c.scheduled_date).split(" ")[1]}</span>
              <span className="grow"><b>{c.property}</b><span className="muted small">{nextGuests(c, t)}{c.guests ? ` · ${c.guests} guests` : ""}</span></span>
            </Link>
            <CleanerPick c={c} team={team} onAssign={assign} />
          </div>
        ))}</div>}
      </section>
    </>)}

    {tab === "done" && (
      !done ? <p className="muted">Loading…</p> : done.cleans.length === 0 ? <div className="cl-empty"><b>No finished cleans yet</b></div> : (
        <div className="ios-group">{done.cleans.map((c) => (
          <Link key={c.id} href={`/cleaning/${c.id}`} className="ios-cell cl-row-main">
            <span className="cl-tick" aria-hidden="true">✓</span>
            <span className="grow"><b>{c.property}</b><span className="muted small">{c.cleaner ?? "Unknown"} · {c.finished_at ? ago(c.finished_at) : nice(c.scheduled_date)}{c.started_at && c.finished_at ? ` · ${hm(mins(c.started_at, c.finished_at))}` : ""}</span></span>
            {c.ghost_score !== null && <span className={`ios-pill ${c.ghost_score >= 80 ? "st-fixed" : "amber"}`}>{c.ghost_score}% match</span>}
            {c.restock > 0 && <span className="ios-pill amber">{c.restock} restock</span>}
          </Link>
        ))}</div>
      )
    )}
  </>);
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
        <div className="cl-card-top"><b>{c.property}</b>{late ? <span className="ios-pill red">Overdue</span> : urgent ? <span className="ios-pill amber">Guests today</span> : null}</div>
        <span className="muted small">{c.status === "done" ? `Guest ready ${c.finished_at ? ago(c.finished_at) : ""}` : c.status === "in_progress" && c.started_at ? `Started ${ago(c.started_at)} · ${hm(mins(c.started_at))}` : nextGuests(c, today)}</span>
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

function AddClean({ props, team, onDone }: { props: { id: string; name: string }[]; team: Person[]; onDone: () => void }) {
  const [f, setF] = useState({ propertyId: props[0]?.id ?? "", date: iso(new Date()), dueDate: "", notes: "", cleanerId: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <form className="ios-card cl-sheet" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(""); try { await api("/api/cleaning/cleans", { body: f }); onDone(); } catch (x) { setErr((x as Error).message); setBusy(false); } }}>
      <h3>Add a clean</h3>
      <p className="muted small">For deep cleans, mid-stay cleans or bookings the Channel Manager doesn&apos;t know about.</p>
      <div className="row">
        <div className="field grow"><label htmlFor="ac-p">Property</label><select id="ac-p" value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value })}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div className="field grow"><label htmlFor="ac-c">Cleaner</label><select id="ac-c" value={f.cleanerId} onChange={(e) => setF({ ...f, cleanerId: e.target.value })}><option value="">Assign later</option>{team.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
      </div>
      <div className="row">
        <div className="field" style={{ flex: "1 1 150px" }}><label htmlFor="ac-d">Clean on</label><input id="ac-d" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
        <div className="field" style={{ flex: "1 1 150px" }}><label htmlFor="ac-n">Next guests arrive <span className="muted">(optional)</span></label><input id="ac-n" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></div>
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
        <p className="muted">{!today ? "Loading your day…" : jobs.length === 0 ? "No cleans today. Enjoy the break." : left === 0 ? "All done for today. Every property is guest ready ✓" : `${left} clean${left === 1 ? "" : "s"} to do today`}{many && !only ? ` for ${hosts.length} hosts` : ""}</p>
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
              <span className="small">{c.status === "done" ? "Guest ready ✓" : c.status === "in_progress" ? `In progress · ${c.tasks_done}/${c.tasks} tasks` : nextGuests(c, t)}</span>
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
            <span className="grow"><b>{c.property}</b><span className="muted small">{many ? `${c.host} · ` : ""}{nextGuests(c, t)}{c.guests ? ` · ${c.guests} guests` : ""}</span></span>
            <span className="find-go" aria-hidden="true">›</span>
          </Link>
        ))}</div>
      </section>
    )}
    {me.cleaning_only && <p className="muted small" style={{ textAlign: "center" }}>Signed in as {me.name} · <Link href="/cleaning/invoices">Invoices</Link> · <Link href="/cleaning/account">My account</Link></p>}
  </>);
}
