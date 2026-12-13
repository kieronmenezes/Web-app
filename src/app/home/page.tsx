"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import StaffGate, { type Me } from "@/components/StaffGate";
import { api } from "@/components/client";
import { confirmBox } from "@/lib/dialog";
import { Sheet } from "../onboarding/kit";

type Stay = { id: string; property: string; property_id: string; guest: string; guests: number | null; channel: string; check_in: string; check_out: string; next?: Stay };
type Auto = { key: string; title: string; n: number; href: string; done: boolean; points: number };
type Todo = { id: string; title: string; due: string | null; done: boolean; done_by: string; overdue: boolean };
type Game = { total: number; done: number; score: number; points: number; today: number; streak: number; week: { day: string; cleared: boolean }[];
  level: { name: string; index: number; next: { name: string; toGo: number } | null; progress: number } };
type Data = {
  date: string; span: "day" | "week"; today: string; from: string; to: string;
  counts: { staying: number; arrivals: number; departures: number; turnovers: number; cleans: number; unassigned: number; enquiries: number | null; requests: number | null; repairs: number; occupancy: number; homes: number };
  arrivals: Stay[]; departures: Stay[]; staying: Stay[]; turnovers: Stay[]; auto: Auto[]; todos: Todo[]; game: Game;
};

const SITE: Record<string, string> = { airbnb: "Airbnb", booking: "Booking.com", vrbo: "Vrbo", expedia: "Expedia", direct: "Direct", other: "Other" };
const add = (d: string, n: number) => new Date(+new Date(d + "T12:00:00Z") + n * 86400_000).toISOString().slice(0, 10);
const nice = (d: string, o: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
const nights = (a: string, b: string) => Math.round((+new Date(b) - +new Date(a)) / 86400_000);

export default function HomePage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide hm-page"><Home me={me} /></div></main>}</StaffGate>;
}

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Home({ me }: { me: Me }) {
  const [span, setSpan] = useState<"day" | "week">("day");
  const [date, setDate] = useState<string | null>(null);
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<null | "staying" | "arrivals" | "departures" | "turnovers">(null);
  const [tab, setTab] = useState<"todo" | "in" | "out">("todo");
  const [pop, setPop] = useState<{ id: string; n: number } | null>(null);
  const [cheer, setCheer] = useState(false);
  const was = useRef<number | null>(null);
  const load = useCallback(() => api<Data>(`/api/home?span=${span}${date ? `&d=${date}` : ""}`).then((r) => { setD(r); setErr(""); }).catch((e) => setErr(e.message)), [span, date]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const i = setInterval(load, 120_000); return () => clearInterval(i); }, [load]);
  // A cheer when the list goes from not done to all done.
  useEffect(() => {
    if (!d) return;
    const allDone = d.game.total > 0 && d.game.done === d.game.total;
    if (was.current !== null && was.current < d.game.total && allDone) { setCheer(true); setTimeout(() => setCheer(false), 2600); }
    was.current = d.game.done;
  }, [d]);

  if (err && !d) return <p className="callout">{err}</p>;
  if (!d) return <p className="muted">Loading your day…</p>;
  const c = d.counts, g = d.game;
  const day = date ?? d.today;
  const step = span === "week" ? 7 : 1;
  const isToday = day === d.today;
  const label = span === "week" ? `${nice(d.from, { day: "numeric", month: "short" })} to ${nice(d.to, { day: "numeric", month: "short" })}` : isToday ? `Today, ${nice(day, { weekday: "long", day: "numeric", month: "long" })}` : nice(day, { weekday: "long", day: "numeric", month: "long" });
  const tiles = [
    { k: "arrivals" as const, label: span === "week" ? "Arriving" : "Check-ins", n: c.arrivals, icon: "in", tone: "t-blue" },
    { k: "departures" as const, label: span === "week" ? "Leaving" : "Check-outs", n: c.departures, icon: "out", tone: "t-amber" },
    { k: "staying" as const, label: "Mid-stay", n: c.staying, icon: "bed", tone: "t-green" },
    { k: "turnovers" as const, label: "Same-day turnovers", n: c.turnovers, icon: "swap", tone: "t-coral" },
  ];

  async function tick(t: Todo) {
    setD((x) => x && { ...x, todos: x.todos.map((y) => (y.id === t.id ? { ...y, done: !t.done } : y)) });
    if (!t.done) { setPop({ id: t.id, n: 10 }); setTimeout(() => setPop(null), 1100); }
    try { await api(`/api/home/todos/${t.id}`, { method: "PATCH", body: { done: !t.done } }); } catch (e) { setErr((e as Error).message); }
    load();
  }
  async function remove(t: Todo) {
    if (!(await confirmBox(`Delete "${t.title}"?`, { title: "Delete this to-do?", ok: "Delete", danger: true }))) return;
    await api(`/api/home/todos/${t.id}`, { method: "DELETE" }).catch((e) => setErr(e.message));
    load();
  }

  return (
    <div className="hm">
      <header className="hm-head">
        <div className="grow">
          <p className="hm-hi">{greeting()}, {me.name.split(/\s+/)[0]}</p>
          <h1>{label}</h1>
        </div>
        <div className="hm-nav">
          <div className="hm-seg" role="group" aria-label="Show">
            <button aria-pressed={span === "day"} onClick={() => setSpan("day")}>Day</button>
            <button aria-pressed={span === "week"} onClick={() => setSpan("week")}>Week</button>
          </div>
          <button className="hm-arrow" aria-label={span === "week" ? "Previous week" : "Previous day"} onClick={() => setDate(add(day, -step))}>‹</button>
          <button className="hm-today" disabled={isToday} onClick={() => setDate(null)}>Today</button>
          <button className="hm-arrow" aria-label={span === "week" ? "Next week" : "Next day"} onClick={() => setDate(add(day, step))}>›</button>
        </div>
      </header>
      {err && <p className="callout small">{err}</p>}

      <div className="hm-grid">
        {/* Stays at a glance */}
        <section className="hm-stats" aria-label="Stays">
          {tiles.map((t) => (
            <button key={t.k} className={`hm-tile ${t.tone}`} onClick={() => setOpen(t.k)} disabled={!t.n}>
              <span className="hm-ico" aria-hidden="true"><Glyph n={t.icon} /></span>
              <b>{t.n}</b><span>{t.label}</span>
            </button>
          ))}
          <Link className="hm-tile t-violet" href="/cleaning">
            <span className="hm-ico" aria-hidden="true"><Glyph n="broom" /></span>
            <b>{c.cleans}</b><span>Cleans{c.unassigned ? <em> · {c.unassigned} need a cleaner</em> : ""}</span>
          </Link>
          {c.enquiries !== null ? (
            <Link className="hm-tile t-rose" href="/inbox">
              <span className="hm-ico" aria-hidden="true"><Glyph n="chat" /></span>
              <b>{c.enquiries + (c.requests ?? 0)}</b><span>Enquiries &amp; requests</span>
            </Link>
          ) : (
            <Link className="hm-tile t-rose" href="/staff">
              <span className="hm-ico" aria-hidden="true"><Glyph n="wrench" /></span>
              <b>{c.repairs}</b><span>Repairs open</span>
            </Link>
          )}
          <div className="hm-occ" aria-label={`${c.occupancy}% full`}>
            <div className="hm-occ-top"><b>{c.occupancy}% full</b><span className="muted small">{c.homes} home{c.homes === 1 ? "" : "s"} · {span === "week" ? "this week" : "tonight"}</span></div>
            <div className="hm-bar"><i style={{ width: `${Math.min(100, c.occupancy)}%` }} /></div>
          </div>
        </section>

        {/* The game */}
        <section className="hm-game" aria-label="Your progress">
          <Ring score={g.score} done={g.done} total={g.total} />
          <div className="hm-game-side">
            <div className="hm-pts"><b>{g.points.toLocaleString("en-GB")}</b><span>points{g.today ? <em> · +{g.today} today</em> : ""}</span></div>
            <div className="hm-streak">
              <span className={`hm-flame${g.streak ? " on" : ""}`} aria-hidden="true"><Glyph n="flame" /></span>
              <span><b>{g.streak}-day streak</b><small className="muted">{g.streak ? "Clear today's list to keep it going" : "Clear today's list to start one"}</small></span>
            </div>
            <div className="hm-week" aria-label="Last 7 days">
              {g.week.map((w) => <i key={w.day} className={w.cleared ? "on" : w.day === d.today ? "now" : ""} title={`${nice(w.day)}${w.cleared ? ": all clear" : ""}`} />)}
            </div>
            <div className="hm-level">
              <div className="hm-level-top"><b>{g.level.name}</b>{g.level.next && <span className="muted small">{g.level.next.toGo} to {g.level.next.name}</span>}</div>
              <div className="hm-bar gold"><i style={{ width: `${Math.round(g.level.progress * 100)}%` }} /></div>
            </div>
          </div>
        </section>

        {/* Phones: one card with tabs instead of a long page */}
        <div className="hm-tabs" role="tablist" aria-label="Lists">
          <button role="tab" aria-selected={tab === "todo"} onClick={() => setTab("todo")}>To-do <em>{g.total - g.done}</em></button>
          <button role="tab" aria-selected={tab === "in"} onClick={() => setTab("in")}>Arriving <em>{c.arrivals}</em></button>
          <button role="tab" aria-selected={tab === "out"} onClick={() => setTab("out")}>Leaving <em>{c.departures}</em></button>
        </div>

        <section className={`hm-card hm-todo${tab === "todo" ? " show" : ""}`} aria-label="To-do list">
          <header><h2>Today&apos;s list</h2><span className="muted small">{g.done} of {g.total} done</span></header>
          <div className="hm-scroll">
            {d.auto.length + d.todos.length === 0 && <p className="hm-empty">Nothing waiting. Add your own to-dos below, and TrustiHost adds jobs it spots, like guests to reply to or cleans without a cleaner.</p>}
            <ul className="hm-list">
              {d.auto.filter((a) => !a.done).map((a) => (
                <li key={a.key} className="hm-item auto">
                  <span className="hm-check" aria-hidden="true" />
                  <Link className="grow" href={a.href}><span className="hm-t">{a.title}</span><small>Spotted by TrustiHost · +{a.points}</small></Link>
                  <Link className="hm-go" href={a.href} aria-label={`Go: ${a.title}`}>Go ›</Link>
                </li>
              ))}
              {d.todos.filter((t) => !t.done).map((t) => (
                <li key={t.id} className="hm-item">
                  <button className="hm-check" role="checkbox" aria-checked={false} aria-label={`Done: ${t.title}`} onClick={() => tick(t)} />
                  <span className="grow"><span className="hm-t">{t.title}</span>{t.due && <small className={t.overdue ? "late" : ""}>{t.overdue ? "Overdue · " : ""}{nice(t.due)}</small>}</span>
                  {pop?.id === t.id && <span className="hm-plus" aria-hidden="true">+{pop.n}</span>}
                  <button className="hm-del" aria-label={`Delete ${t.title}`} onClick={() => remove(t)}>×</button>
                </li>
              ))}
              {[...d.auto.filter((a) => a.done).map((a) => ({ id: "a:" + a.key, title: a.title, sub: `+${a.points}`, todo: null as Todo | null })),
                ...d.todos.filter((t) => t.done).map((t) => ({ id: t.id, title: t.title, sub: t.done_by ? `${t.done_by} · +10` : "+10", todo: t }))].map((x) => (
                <li key={x.id} className="hm-item done">
                  {x.todo ? <button className="hm-check on" role="checkbox" aria-checked={true} aria-label={`Not done: ${x.title}`} onClick={() => tick(x.todo!)}><Glyph n="tick" /></button>
                    : <span className="hm-check on" aria-hidden="true"><Glyph n="tick" /></span>}
                  <span className="grow"><span className="hm-t">{x.title}</span><small>{x.sub}</small></span>
                  {pop?.id === x.id && <span className="hm-plus" aria-hidden="true">+{pop.n}</span>}
                </li>
              ))}
            </ul>
          </div>
          <AddTodo today={d.today} onAdded={load} />
        </section>

        <section className={`hm-card hm-moves${tab !== "todo" ? " show" : ""}`} aria-label="Coming and going">
          <header><h2>Coming &amp; going</h2>{span === "week" && <span className="muted small">This week</span>}</header>
          <div className="hm-scroll">
            <div className={`hm-movecol${tab === "in" ? " show" : ""}`}>
              <h3><span className="dot in" />Arriving · {c.arrivals}</h3>
              {d.arrivals.length ? d.arrivals.map((s) => <StayRow key={s.id} s={s} when={span === "week" ? s.check_in : null} />) : <p className="muted small">No one arriving.</p>}
            </div>
            <div className={`hm-movecol${tab === "out" ? " show" : ""}`}>
              <h3><span className="dot out" />Leaving · {c.departures}</h3>
              {d.departures.length ? d.departures.map((s) => <StayRow key={s.id} s={s} when={span === "week" ? s.check_out : null} turnover={d.arrivals.some((a) => a.property_id === s.property_id && a.check_in === s.check_out)} />) : <p className="muted small">No one leaving.</p>}
            </div>
          </div>
        </section>
      </div>

      {cheer && <div className="hm-cheer" role="status"><b>All clear!</b><span>+50 bonus · streak kept</span>{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ ["--i" as string]: i }} />)}</div>}

      {open && <Sheet title={tiles.find((t) => t.k === open)!.label} sub={label} onClose={() => setOpen(null)}>
        <div className="hm-sheet">
          {(open === "turnovers" ? d.turnovers : d[open]).map((s) => (
            <div key={s.id} className="hm-srow">
              <div className="grow"><b>{s.guest}</b><span className="muted small">{s.property}</span></div>
              <div className="hm-sdates small">
                <span>{nice(s.check_in, { day: "numeric", month: "short" })} → {nice(s.check_out, { day: "numeric", month: "short" })}</span>
                <span className="muted">{nights(s.check_in, s.check_out)} night{nights(s.check_in, s.check_out) === 1 ? "" : "s"}{s.guests ? ` · ${s.guests} guest${s.guests === 1 ? "" : "s"}` : ""} · {SITE[s.channel] ?? s.channel}</span>
                {open === "turnovers" && s.next && <span className="hm-next">Next: {s.next.guest} arrives the same day</span>}
              </div>
            </div>
          ))}
        </div>
      </Sheet>}
    </div>
  );
}

function StayRow({ s, when, turnover }: { s: Stay; when: string | null; turnover?: boolean }) {
  return (
    <div className="hm-stay">
      <span className="hm-av" aria-hidden="true">{s.guest.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
      <span className="grow"><b>{s.guest}</b><small className="muted">{s.property}{s.guests ? ` · ${s.guests} guest${s.guests === 1 ? "" : "s"}` : ""}</small></span>
      <span className="hm-stay-r small">{when ? nice(when, { weekday: "short", day: "numeric" }) : SITE[s.channel] ?? s.channel}{turnover && <em>Turnover</em>}</span>
    </div>
  );
}

function AddTodo({ today, onAdded }: { today: string; onAdded: () => void }) {
  const [title, setTitle] = useState(""), [due, setDue] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true); setErr("");
    try { await api("/api/home/todos", { body: { title, due: due || null } }); setTitle(""); setDue(""); onAdded(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <form className="hm-add" onSubmit={save}>
      <input aria-label="New to-do" placeholder="Add a to-do…" value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} />
      <input aria-label="Due date (optional)" type="date" min={today} value={due} onChange={(e) => setDue(e.target.value)} />
      <button className="btn primary small" disabled={busy || !title.trim()}>Add</button>
      {err && <p className="small hm-err">{err}</p>}
    </form>
  );
}

/** Today's score as a ring: the share of the list done. */
function Ring({ score, done, total }: { score: number; done: number; total: number }) {
  const r = 42, len = 2 * Math.PI * r;
  return (
    <div className="hm-ring" role="img" aria-label={`${done} of ${total} done today`}>
      <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r={r} className="bg" /><circle cx="50" cy="50" r={r} className="fg" strokeDasharray={len} strokeDashoffset={len * (1 - score / 100)} /></svg>
      <div><b>{total ? `${done}/${total}` : "✓"}</b><small>{total ? (done === total ? "All clear" : "done today") : "Nothing due"}</small></div>
    </div>
  );
}

function Glyph({ n }: { n: string }) {
  const P: Record<string, string> = {
    in: "M10 17l5-5-5-5M15 12H3M14 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5",
    out: "M15 17l5-5-5-5M20 12H8M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5",
    bed: "M3 18V6M3 13h18v5M21 18v-5a3 3 0 0 0-3-3h-7v3M7 11.5a1.5 1.5 0 1 0 0-.01",
    swap: "M4 8h13l-3.5-3.5M20 16H7l3.5 3.5",
    broom: "M14 4l6 6M12 6l6 6-7 7H6l-1-5 7-8zM9 13l2 2",
    chat: "M4 5h16v11H9l-5 4z",
    wrench: "M14.5 6.5a4 4 0 0 0 5 5L13 18a2.1 2.1 0 0 1-3-3l6.5-6.5a4 4 0 0 0-5-5l2.5 2.5-1.5 1.5z",
    flame: "M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.4 2.4-5.4 3.6-8.3.4 1.8 1.4 3 2.6 3.6.2-2.8 1.6-5 3.3-6.6 0 3.3 3.5 5.5 3.5 10.6C18.5 18.1 15.9 21 12 21z",
    tick: "M5 12.5 10 17.5 19.5 7",
  };
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={P[n]} /></svg>;
}
