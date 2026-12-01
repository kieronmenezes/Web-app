"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import StaffGate, { type Me } from "@/components/StaffGate";
import { api, ago } from "@/components/client";

type Clean = { id: string; property_id: string; property: string; scheduled_date: string; due_date: string | null; status: string; cleaner: string | null; cleaner_id: string | null;
  host_notes: string | null; guests: number | null; nights: number | null; guest_name: string | null; auto_key: string | null; finished_at: string | null; tasks: number; tasks_done: number; restock: number };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const nice = (s: string) => new Date(s + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const STATUS: Record<string, [string, string]> = { scheduled: ["To do", "sev-routine"], in_progress: ["In progress", "s-escalated"], done: ["Done", "s-fixed"] };

export default function CleaningPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide"><Board me={me} /></div></main>}</StaffGate>;
}

function Board({ me }: { me: Me }) {
  const [view, setView] = useState<"open" | "done">("open");
  const [mine, setMine] = useState(!me.is_admin);
  const [data, setData] = useState<{ cleans: Clean[]; properties: { id: string; name: string }[] } | null>(null);
  const [err, setErr] = useState("");
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => api<{ cleans: Clean[]; properties: { id: string; name: string }[] }>(`/api/cleaning/cleans?view=${view}${mine ? "&mine=1" : ""}`).then((d) => { setData(d); setErr(""); }).catch((e) => setErr(e.message)), [view, mine]);
  useEffect(() => { load(); }, [load]);
  const today = iso(new Date());
  const groups = new Map<string, Clean[]>();
  for (const c of data?.cleans ?? []) {
    const k = view === "done" ? "Finished" : c.scheduled_date < today ? "Overdue" : c.scheduled_date === today ? "Today" : nice(c.scheduled_date);
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  const todayCount = data?.cleans.filter((c) => c.scheduled_date <= today && c.status !== "done").length ?? 0;
  return (<>
    <div className="row">
      <div className="field grow" style={{ gap: 4 }}><span className="label">Cleaning Portal</span><h1>{view === "done" ? "Finished cleans" : data ? (todayCount ? `${todayCount} clean${todayCount === 1 ? "" : "s"} due today` : "No cleans due today") : "Loading…"}</h1></div>
      {me.is_admin && <><Link className="btn" href="/cleaning/setup">Checklists &amp; supplies</Link><button className="btn primary" onClick={() => setAdding(!adding)}>{adding ? "Close" : "+ Add a clean"}</button></>}
    </div>
    <p className="muted small">Cleans are created automatically for every check-out in the Channel Manager, due before the next guests arrive.</p>
    {adding && data && <AddClean props={data.properties} onDone={() => { setAdding(false); load(); }} />}
    <div className="row">
      <div className="seg" role="group" aria-label="Show"><button aria-pressed={view === "open"} onClick={() => setView("open")}>To do</button><button aria-pressed={view === "done"} onClick={() => setView("done")}>Finished</button></div>
      <label className="check"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only my cleans</label>
    </div>
    {err && <p className="callout">{err}</p>}
    {data && data.cleans.length === 0 && <div className="empty">{view === "done" ? "No finished cleans yet." : mine ? "No cleans assigned to you. Untick “Only my cleans” to see everyone's." : "Nothing scheduled. Cleans appear here when bookings are in the Channel Manager, or add one above."}</div>}
    {[...groups].map(([g, list]) => (
      <section key={g} className="field" style={{ gap: 8 }}>
        <span className="label" style={g === "Overdue" ? { color: "var(--red)" } : undefined}>{g} · {list.length}</span>
        <div className="list">{list.map((c) => {
          const sameDay = c.due_date && c.due_date <= c.scheduled_date;
          const [label, cls] = STATUS[c.status] ?? [c.status, "sev-routine"];
          return (
            <Link key={c.id} href={`/cleaning/${c.id}`} className={`item${sameDay && c.status !== "done" ? " urgent" : ""}`}>
              <span className="t">{c.property}</span><span className={`pill ${cls}`}>{label}</span>
              <span className="m">
                <span>{nice(c.scheduled_date)}</span>
                {c.due_date ? <span style={sameDay ? { color: "var(--amber)", fontWeight: 700 } : undefined}>{sameDay ? "Next guests arrive the same day" : `Next guests ${nice(c.due_date)}`}</span> : <span>No next booking</span>}
                {c.guests ? <span>{c.guests} guests · {c.nights} nights</span> : null}
                <span>{c.cleaner ? `Cleaner: ${c.cleaner}` : "Unassigned"}</span>
                {c.tasks > 0 && <span>{c.tasks_done}/{c.tasks} tasks</span>}
                {c.restock > 0 && <span style={{ color: "var(--amber)", fontWeight: 700 }}>{c.restock} to restock</span>}
                {c.host_notes && <span>📝 Notes from host</span>}
                {c.finished_at && <span>finished {ago(c.finished_at)}</span>}
              </span>
            </Link>
          );
        })}</div>
      </section>
    ))}
  </>);
}

function AddClean({ props, onDone }: { props: { id: string; name: string }[]; onDone: () => void }) {
  const [f, setF] = useState({ propertyId: props[0]?.id ?? "", date: iso(new Date()), dueDate: "", notes: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <form className="panel" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(""); try { await api("/api/cleaning/cleans", { body: f }); onDone(); } catch (x) { setErr((x as Error).message); setBusy(false); } }}>
      <div className="row">
        <div className="field grow"><label htmlFor="ac-p">Property</label><select id="ac-p" value={f.propertyId} onChange={(e) => setF({ ...f, propertyId: e.target.value })}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div className="field" style={{ flex: "1 1 150px" }}><label htmlFor="ac-d">Clean on</label><input id="ac-d" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
        <div className="field" style={{ flex: "1 1 150px" }}><label htmlFor="ac-n">Next guests arrive <span className="muted">(optional)</span></label><input id="ac-n" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></div>
      </div>
      <div className="field"><label htmlFor="ac-t">Notes for the cleaner</label><input id="ac-t" type="text" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. Deep clean: oven and inside windows" /></div>
      {err && <p className="callout">{err}</p>}
      <button className="btn primary" style={{ alignSelf: "flex-start" }} disabled={busy || !f.propertyId}>Add clean</button>
    </form>
  );
}
