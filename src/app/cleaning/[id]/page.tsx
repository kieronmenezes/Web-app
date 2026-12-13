"use client";
import { confirmBox } from "@/lib/dialog";
import Link from "next/link";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { upload, uploadPresigned } from "@vercel/blob/client";
import StaffGate, { type Me, type Services } from "@/components/StaffGate";
import { api, ago, shrinkPhoto } from "@/components/client";
import { CATEGORIES } from "@/lib/categories";
import { GhostCamera, Ring } from "../ui";

type Verdict = { score?: number; verdict?: "guest_ready" | "check"; notes?: string[]; off?: boolean };
type Media = { id: string; task_id: string | null; stage: string; kind: string; mime: string; url: string; section: string | null; ai: Verdict | null; created_at: string };
type Task = { id: string; section: string; label: string; kind: "check" | "photo" | "video"; required: boolean; done: boolean; done_at: string | null; done_by_name: string | null; note: string | null; media: Media[] };
type Item = { id: string; name: string; par: number; unit: string; count: number | null };
type Detail = {
  clean: { id: string; property_id: string; scheduled_date: string; due_date: string | null; status: string; cleaner_id: string | null; cleaner: string | null; host_notes: string | null;
    guests: number | null; nights: number | null; guest_name: string | null; checkout_time?: string | null; checkin_time?: string | null; started_at: string | null; finished_at: string | null; finish_note: string | null };
  property: { name: string; city: string; address: string; notes: string };
  tasks: Task[]; preview: { section: string; label: string; kind: string; required: boolean }[]; media: Media[]; inventory: Item[];
  focus: { reported: { id: string; title: string; status: string; created_at: string }[]; lastLow: { name: string; count: number; par: number }[] };
  problems: string[]; team: { id: string; name: string; is_cleaner: boolean; cleaning_only?: boolean }[];
  refs: { section: string; url: string }[]; minutes: number | null;
};

const nice = (s: string) => new Date(s + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const hm = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`);
const SUPPLIES = "__supplies", FINISH = "__finish";

export default function CleanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <StaffGate>{(me, services) => <main className="wrap"><div className="col ios cl cl-one"><Clean id={id} me={me} services={services} /></div></main>}</StaffGate>;
}

function Clean({ id, me, services }: { id: string; me: Me; services: Services }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [step, setStep] = useState<string | null>(null);
  const [restock, setRestock] = useState<{ name: string; count: number; par: number; unit: string }[] | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const load = useCallback(() => api<Detail>(`/api/cleaning/cleans/${id}`).then((x) => { setD(x); setErr(""); return x; }).catch((e) => { setErr(e.message); return null; }), [id]);
  useEffect(() => { load(); }, [load]);

  // Wait for the AI's Ghost Frame verdict (it arrives a few seconds after the photo).
  const waiting = d?.media.some((m) => m.stage === "ghost" && !m.ai && Date.now() - Date.parse(m.created_at) < 90000);
  useEffect(() => { if (!waiting) return; const t = setTimeout(load, 2500); return () => clearTimeout(t); }, [waiting, d, load]);

  const rooms = d ? [...new Set(d.tasks.map((t) => t.section))] : [];
  const ghostOf = (room: string) => d?.media.find((m) => m.stage === "ghost" && m.section === room) ?? null;
  const refOf = (room: string) => d?.refs.find((r) => r.section === room) ?? null;
  const roomDone = (room: string) => !!d && d.tasks.filter((t) => t.section === room).every((t) => t.done) && (!refOf(room) || !!ghostOf(room));
  const steps = d ? [...rooms, ...(d.inventory.length ? [SUPPLIES] : []), FINISH] : [];
  // Open on the first room that still needs work.
  useEffect(() => { if (d && d.clean.status === "in_progress" && step === null && rooms.length) setStep(rooms.find((r) => !roomDone(r)) ?? (d.inventory.length ? SUPPLIES : FINISH)); });
  const go = (s: string) => { setStep(s); requestAnimationFrame(() => top.current?.scrollIntoView({ behavior: "smooth", block: "start" })); };

  const act = async (label: string, fn: () => Promise<unknown>) => { setBusy(label); setErr(""); try { await fn(); await load(); } catch (e) { setErr((e as Error).message); } finally { setBusy(""); } };

  if (!d) return err ? <p className="callout">{err}</p> : <p className="muted">Loading clean…</p>;
  const c = d.clean;
  const running = c.status === "in_progress";
  const done = c.status === "done";
  const total = d.tasks.length + d.refs.filter((r) => rooms.includes(r.section)).length;
  const finished = d.tasks.filter((t) => t.done).length + d.refs.filter((r) => rooms.includes(r.section) && ghostOf(r.section)).length;
  const p = done ? 100 : total ? Math.round((finished / total) * 100) : 0;
  const scores = d.media.filter((m) => m.stage === "ghost" && typeof m.ai?.score === "number").map((m) => m.ai!.score!);
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  const stepIdx = step ? steps.indexOf(step) : -1;
  const next = stepIdx >= 0 ? steps[stepIdx + 1] : undefined;
  const label = (s: string) => (s === SUPPLIES ? "Supplies" : s === FINISH ? "Guest ready" : s);

  return (<>
    <div className="cl-topline">
      <Link className="cl-back" href="/cleaning">‹ {me.is_admin ? "Cleaning board" : "My cleans"}</Link>
      {me.is_admin && !me.cleaning_only
        ? c.cleaner_id && c.cleaner_id !== me.id && <Link className="cl-msg" href={`/cleaning/messages?c=${c.cleaner_id}&clean=${c.id}`}>💬 Message {c.cleaner?.split(" ")[0] ?? "cleaner"}</Link>
        : <Link className="cl-msg" href={`/cleaning/messages?clean=${c.id}&open=1`}>💬 Message {me.links?.length ? me.account_name : "host"}</Link>}
    </div>

    <section className={`cl-hero ${done ? "ready" : running ? "now" : ""}`}>
      <div className="grow">
        <span className="cl-kicker">{me.links?.length ? `${me.account_name} · ` : ""}{done ? "Guest ready ✓" : running ? "Cleaning now" : "Turnover clean"}</span>
        <h1>{d.property.name}</h1>
        <p>{nice(c.scheduled_date)}{d.property.address ? ` · ${d.property.address}` : ""}</p>
        <div className="cl-chips">
          {c.due_date && <span className={c.due_date <= c.scheduled_date ? "warn" : ""}>{c.due_date <= c.scheduled_date ? "Next guests arrive the same day" : `Next guests ${nice(c.due_date)}`}</span>}
          {c.checkout_time && <span>Check-out {c.checkout_time}</span>}
          {c.checkin_time && <span>Check-in {c.checkin_time}</span>}
          {c.guests ? <span>{c.guests} guest{c.guests === 1 ? "" : "s"}{c.nights ? ` · ${c.nights} night${c.nights === 1 ? "" : "s"}` : ""}</span> : null}
          {(running || done) && d.minutes !== null && <span>{done ? `Took ${hm(d.minutes)}` : `${hm(d.minutes)} so far`}</span>}
          {avg !== null && <span>Ghost Frame {avg}%</span>}
        </div>
      </div>
      {(running || done) && <Ring p={p} done={done} size={76} />}
    </section>

    <Briefing d={d} open={!running} />

    {me.is_admin && <HostControls key={`${d.clean.status}${d.clean.cleaner_id}`} d={d} reload={load} />}
    {err && <p className="callout">{err}</p>}

    {c.status === "scheduled" && (
      <section className="ios-card cl-start">
        {c.cleaner_id && c.cleaner_id !== me.id && !me.is_admin ? null : <>
          <h3>Ready when you are</h3>
          <p className="muted small">Tap start when you arrive. We&apos;ll guide you room by room{d.refs.length ? ", and show you exactly how each room should look" : ""}.</p>
          <button className="ios-btn cl-big" disabled={!!busy} onClick={() => act("start", () => api(`/api/cleaning/cleans/${id}/start`, { body: {} }))}>{busy === "start" ? "Starting…" : "Start clean"}</button>
        </>}
        {d.preview.length > 0 && <details><summary className="small">What&apos;s on the checklist ({d.preview.length} tasks{d.refs.length ? `, ${d.refs.length} Ghost Frame${d.refs.length === 1 ? "" : "s"}` : ""})</summary>
          <ul className="small" style={{ paddingLeft: 18 }}>{d.preview.map((x, i) => <li key={i}>{x.section}: {x.label}{x.kind !== "check" ? ` (${x.kind})` : ""}{x.required ? " *" : ""}</li>)}</ul></details>}
      </section>
    )}

    {running && step && (<>
      <div ref={top} className="cl-steps" role="tablist" aria-label="Rooms">
        {steps.map((s, i) => {
          const ok = s === FINISH ? false : s === SUPPLIES ? d.inventory.every((x) => x.count !== null) : roomDone(s);
          return <button key={s} role="tab" aria-selected={s === step} className={`${ok ? "ok" : ""}${s === step ? " on" : ""}`} onClick={() => go(s)}><i>{ok ? "✓" : i + 1}</i>{label(s)}</button>;
        })}
      </div>

      {step !== SUPPLIES && step !== FINISH && (
        <section className="ios-card cl-room" key={step}>
          <div className="row" style={{ alignItems: "baseline" }}><h2 className="grow">{step}</h2><span className="muted small">{d.tasks.filter((t) => t.section === step && t.done).length}/{d.tasks.filter((t) => t.section === step).length}</span></div>
          {refOf(step) && <GhostFrame room={step} refUrl={refOf(step)!.url} shot={ghostOf(step)} cleanId={id} reload={load} />}
          <div className="cl-tasks">{d.tasks.filter((t) => t.section === step).map((t) => <TaskRow key={t.id} t={t} cleanId={id} running videos={!!services.videos} reload={load} />)}</div>
          <div className="row cl-nav">
            <ReportProblem cleanId={id} room={step} />
            {next && <button className="ios-btn" onClick={() => go(next)}>Next: {label(next)} ›</button>}
          </div>
        </section>
      )}

      {step === SUPPLIES && <Inventory cleanId={id} items={d.inventory} running reload={load} onNext={() => go(FINISH)} />}

      {step === FINISH && (
        <section className="ios-card cl-finish">
          <h2>Guest ready?</h2>
          {d.problems.length > 0 ? (<div className="cl-todo"><b>Still to do</b>
            {d.problems.map((x) => {
              const room = x.startsWith("Ghost Frame photo: ") ? x.slice(19) : d.tasks.find((t) => x === `Required: ${t.label}`)?.section;
              const target = x.startsWith("Inventory") ? SUPPLIES : room;
              return <button key={x} className="ios-cell link" onClick={() => target && go(target)}>{x}<span className="find-go">›</span></button>;
            })}</div>)
            : <p className="callout ok">Everything&apos;s done. Mark the listing guest ready.</p>}
          <FinishForm disabled={!!busy || d.problems.length > 0} busy={busy === "finish"} onFinish={(note) => act("finish", async () => { const r = await api<{ restock: { name: string; count: number; par: number; unit: string }[] }>(`/api/cleaning/cleans/${id}/finish`, { body: { note } }); setRestock(r.restock); })} />
          <ReportProblem cleanId={id} room="" />
        </section>
      )}
    </>)}

    {done && <Summary d={d} avg={avg} restock={restock} me={me} reopen={() => act("reopen", () => api(`/api/cleaning/cleans/${id}`, { method: "PATCH", body: { reopen: true } }))} />}
  </>);
}

/* What the cleaner should know before starting: host notes, issues during the stay, what was low last time. */
function Briefing({ d, open }: { d: Detail; open: boolean }) {
  const c = d.clean;
  const items = [
    c.host_notes && <div key="n" className="cl-brief host"><b>From your host</b><p>{c.host_notes}</p></div>,
    d.focus.reported.length > 0 && <div key="r" className="cl-brief"><b>Reported during this stay</b><ul>{d.focus.reported.map((r) => <li key={r.id}>{r.title} <span className="muted small">({r.status === "fixed" || r.status === "resolved" ? "fixed" : "still open"} · {ago(r.created_at)})</span></li>)}</ul></div>,
    d.focus.lastLow.length > 0 && <div key="l" className="cl-brief"><b>Low last time</b><p>{d.focus.lastLow.map((l) => `${l.name} (${l.count}/${l.par})`).join(", ")}. Check they were restocked.</p></div>,
    c.guests ? <div key="g" className="cl-brief"><b>Set up for {c.guests}</b><p>Towels and linen for {c.guests} guest{c.guests === 1 ? "" : "s"}.</p></div> : null,
  ].filter(Boolean);
  if (!items.length && !d.property.notes) return null;
  return (
    <details className="ios-card cl-briefing" open={open}>
      <summary><b>Briefing</b><span className="muted small">{items.length ? `${items.length} thing${items.length === 1 ? "" : "s"} to know` : "Listing notes"}</span></summary>
      {items}
      {d.property.notes && <details><summary className="small">Listing notes</summary><p className="small" style={{ whiteSpace: "pre-wrap" }}>{d.property.notes}</p></details>}
    </details>
  );
}

/* Ghost Frame for one room: the host's picture-perfect photo, the cleaner's matching shot and the AI's verdict. */
function GhostFrame({ room, refUrl, shot, cleanId, reload }: { room: string; refUrl: string; shot: Media | null; cleanId: string; reload: () => void }) {
  const [cam, setCam] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const close = useCallback(() => setCam(false), []);
  async function send(b: Blob) {
    setCam(false); setBusy(true); setErr("");
    try {
      const f = new FormData(); f.set("stage", "ghost"); f.set("section", room); f.append("photo", b, "ghost.jpg");
      await api(`/api/cleaning/cleans/${cleanId}/media`, { form: f }); reload();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const v = shot?.ai;
  const good = v?.verdict === "guest_ready";
  return (
    <div className={`gf-card${shot ? (v && !v.off ? (good ? " good" : " check") : "") : ""}`}>
      <div className="gf-pair">
        <figure>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={refUrl} alt={`How the ${room} should look`} /><figcaption>How it should look</figcaption></figure>
        {shot && <figure>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={shot.url} alt={`Your photo of the ${room}`} /><figcaption>Your photo</figcaption></figure>}
      </div>
      {!shot && !busy && <div className="gf-intro"><b>Ghost Frame</b><span className="small">When the room&apos;s done, line your camera up with the host&apos;s photo. We&apos;ll check it matches before you move on.</span></div>}
      {busy && <p className="small"><span className="spin" /> Uploading…</p>}
      {shot && !v && !busy && <p className="small gf-wait"><span className="spin" /> Comparing with the host&apos;s photo…</p>}
      {v && !v.off && (
        <div className="gf-verdict">
          <b>{good ? `Picture perfect · ${v.score}% match` : `Take another look · ${v.score}% match`}</b>
          {v.notes && v.notes.length > 0 && <ul>{v.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
        </div>
      )}
      {v?.off && <p className="small muted">Photo saved. Your host will compare it.</p>}
      {err && <p className="callout small">{err}</p>}
      <button className={`ios-btn${shot ? " ghost" : ""}`} onClick={() => setCam(true)} disabled={busy}>{shot ? "Retake" : "Open Ghost Frame camera"}</button>
      {cam && <GhostCamera room={room} refUrl={refUrl} onShot={send} onClose={close} />}
    </div>
  );
}

function TaskRow({ t, cleanId, running, videos, reload }: { t: Task; cleanId: string; running: boolean; videos: boolean; reload: () => void }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  useEffect(() => setOptimistic(null), [t.done]);
  const done = optimistic ?? t.done;
  const stage = /before|arriv|start/i.test(t.label) ? "before" : /after|finish/i.test(t.label) ? "after" : "other";
  const wantsVideo = t.kind === "video" && videos;
  const input = `t-${t.id}`;
  async function add(file: File) {
    setErr("");
    try {
      if (file.type.startsWith("video/")) {
        const ext = (file.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "mp4";
        const setup = (await api<{ videos?: { access: "public" | "private"; mode?: "token" | "presigned" } | null }>(`/api/cleaning/video-access`).catch(() => ({ videos: null }))).videos;
        const access = setup?.access ?? "private";
        setBusy("Uploading video…");
        const opts = {
          access, handleUploadUrl: "/api/uploads/clean-video", clientPayload: JSON.stringify({ cleanId }),
          onUploadProgress: ({ percentage }: { percentage: number }) => setBusy(`Uploading video… ${Math.round(percentage)}%`),
        };
        const path = `cleans/${cleanId}/${t.id}.${ext}`;
        const blob = setup?.mode === "presigned"
          ? await uploadPresigned(path, file, opts)
          : await upload(path, file, { ...opts, multipart: file.size > 20 * 1024 * 1024 });
        await api(`/api/cleaning/cleans/${cleanId}/media`, { body: { url: blob.url, pathname: blob.pathname, taskId: t.id, stage } });
      } else {
        setBusy("Uploading photo…");
        const f = new FormData(); f.set("taskId", t.id); f.set("stage", stage); f.append("photo", await shrinkPhoto(file), "photo.jpg");
        await api(`/api/cleaning/cleans/${cleanId}/media`, { form: f });
      }
      reload();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  async function toggle() {
    if (!running || busy) return;
    const want = !done; setOptimistic(want); setErr("");
    try { await api(`/api/cleaning/cleans/${cleanId}/tasks/${t.id}`, { body: { done: want } }); reload(); } catch (x) { setOptimistic(null); setErr((x as Error).message); }
  }
  return (
    <div className={`cl-task${done ? " done" : ""}`}>
      {t.kind === "check" ? (
        <button type="button" className="cl-check" role="checkbox" aria-checked={done} disabled={!running} onClick={toggle}>
          <i aria-hidden="true" /><span>{t.label}{t.required && <em title="Required"> · required</em>}</span>
        </button>
      ) : (
        <div className="cl-media-task">
          <div className="cl-check static"><i aria-hidden="true" className={done ? "" : t.kind} /><span>{t.label}{t.required && <em> · required</em>}</span></div>
          {t.media.length > 0 && <div className="photos">{t.media.map((m) => m.kind === "video"
            ? <video key={m.id} src={m.url} controls playsInline preload="metadata" style={{ width: "100%", maxHeight: 220, borderRadius: 12, background: "#000", gridColumn: "span 2" }} />
            : <a key={m.id} className="ph" href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt={t.label} /></a>)}</div>}
          {running && (busy ? <span className="ios-act" style={{ alignSelf: "flex-start" }}>{busy}</span> : <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {/* Every photo or video step takes either: a before/after video is fine on a photo step, and vice versa. */}
            {videos && <label className="ios-act" htmlFor={`${input}-v`} style={{ cursor: "pointer" }}>{wantsVideo && !t.media.length ? "Record video" : "Video"}</label>}
            <label className="ios-act" htmlFor={`${input}-p`} style={{ cursor: "pointer" }}>{!wantsVideo && !t.media.length ? "Take photo" : "Photo"}</label>
            <label className="ios-act" htmlFor={`${input}-f`} style={{ cursor: "pointer" }}>From phone</label>
            {videos && <input id={`${input}-v`} type="file" hidden accept="video/*" capture="environment" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) add(f); }} />}
            <input id={`${input}-p`} type="file" hidden accept="image/*" capture="environment" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) add(f); }} />
            <input id={`${input}-f`} type="file" hidden accept={videos ? "image/*,video/*" : "image/*"} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) add(f); }} />
          </div>)}
          {running && t.kind === "video" && !videos && <span className="muted small">Video uploads aren&apos;t switched on yet, so take a photo of each room instead. Your host can switch videos on.</span>}
        </div>
      )}
      {done && t.done_by_name && <span className="muted small cl-by">{t.done_by_name.split(" ")[0]}</span>}
      {err && <p className="callout small" style={{ flexBasis: "100%" }}>{err}</p>}
    </div>
  );
}

function Inventory({ cleanId, items, running, reload, onNext }: { cleanId: string; items: Item[]; running: boolean; reload: () => void; onNext?: () => void }) {
  const [counts, setCounts] = useState<Record<string, string>>(() => Object.fromEntries(items.map((i) => [i.id, i.count === null ? "" : String(i.count)])));
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const counted = items.filter((i) => counts[i.id] !== "").length;
  return (
    <section className="ios-card" style={{ gap: 10 }}>
      <div className="row" style={{ alignItems: "baseline" }}><h2 className="grow">Supplies</h2><span className="muted small">{counted}/{items.length} counted</span></div>
      <p className="muted small">Count what&apos;s in the property. Tap “Full” if it&apos;s at the level. Anything short goes on the host&apos;s restock list.</p>
      <div className="ios-group">
        {items.map((i) => {
          const v = counts[i.id]; const n = v === "" ? null : Number(v); const low = n !== null && n < i.par;
          return (
            <div key={i.id} className={`ios-cell cl-inv${low ? " low" : ""}`}>
              <label htmlFor={`inv-${i.id}`} className="grow"><b>{i.name}</b><span className="muted small"> · keep {i.par}{i.unit ? ` ${i.unit}` : ""}</span>{low && <span className="ios-pill amber" style={{ marginLeft: 6 }}>Restock {i.par - n!}</span>}</label>
              {running ? <div className="cl-stepper">
                {n === null && <button type="button" className="ios-act" onClick={() => setCounts({ ...counts, [i.id]: String(i.par) })}>Full</button>}
                <button type="button" aria-label={`One fewer ${i.name}`} onClick={() => setCounts({ ...counts, [i.id]: String(Math.max(0, (n ?? i.par) - 1)) })}>−</button>
                <input id={`inv-${i.id}`} type="text" inputMode="numeric" value={v} placeholder="–" onChange={(e) => setCounts({ ...counts, [i.id]: e.target.value.replace(/[^0-9]/g, "") })} />
                <button type="button" aria-label={`One more ${i.name}`} onClick={() => setCounts({ ...counts, [i.id]: String((n ?? 0) + 1) })}>+</button>
              </div> : <b>{i.count ?? "–"}</b>}
            </div>
          );
        })}
      </div>
      {err && <p className="callout">{err}</p>}
      {running && <div className="row cl-nav">
        <button className="ios-btn ghost" onClick={() => setCounts(Object.fromEntries(items.map((i) => [i.id, counts[i.id] === "" ? String(i.par) : counts[i.id]])))}>Mark the rest full</button>
        <button className="ios-btn" disabled={busy || counted === 0} onClick={async () => {
          setBusy(true); setErr("");
          try {
            await api(`/api/cleaning/cleans/${cleanId}/inventory`, { body: { counts: Object.entries(counts).filter(([, v]) => v !== "").map(([itemId, v]) => ({ itemId, count: Number(v) })) } });
            reload(); if (counted === items.length) onNext?.();
          } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
        }}>{busy ? "Saving…" : counted === items.length ? "Save and continue ›" : "Save counts"}</button>
      </div>}
    </section>
  );
}

function ReportProblem({ cleanId, room }: { cleanId: string; room: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: "", category: "Other", description: "" });
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [sent, setSent] = useState("");
  if (!open) return <div className="grow">{sent && <p className="callout ok small">{sent}</p>}<button className="ios-btn ghost cl-report" onClick={() => setOpen(true)}>⚠ Report a problem</button></div>;
  return (
    <form className="cl-report-form" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try {
        const form = new FormData(); form.set("title", f.title); form.set("category", f.category); form.set("description", room ? `${room}: ${f.description || f.title}` : f.description);
        photos.forEach((p, i) => form.append("photos", p, `damage-${i}.jpg`));
        const r = await api<{ ref: number }>(`/api/cleaning/cleans/${cleanId}/damage`, { form });
        setSent(`Sent to maintenance as MX-${String(r.ref).padStart(4, "0")}. Your host has been told.`); setOpen(false); setF({ title: "", category: "Other", description: "" }); setPhotos([]);
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <h3>Report a problem{room ? ` in the ${room.toLowerCase()}` : ""}</h3>
      <div className="field"><label htmlFor={`dm-t-${room}`}>What&apos;s wrong?</label><input id={`dm-t-${room}`} type="text" maxLength={100} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Cracked mirror, stained sofa, broken glass" /></div>
      <div className="chips">{CATEGORIES.map((c) => <button key={c} type="button" className="chip" aria-pressed={f.category === c} onClick={() => setF({ ...f, category: c })}>{c}</button>)}</div>
      <div className="field"><label htmlFor={`dm-d-${room}`}>Details <span className="muted">(optional)</span></label><textarea id={`dm-d-${room}`} style={{ minHeight: 60 }} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
      <div className="photos">
        {photos.map((p, i) => <div className="ph" key={i}><img src={URL.createObjectURL(p)} alt={`Problem photo ${i + 1}`} /></div>)}
        {photos.length < 4 && <label className="addph" htmlFor={`dm-ph-${room}`}>+ Photo</label>}
      </div>
      <input id={`dm-ph-${room}`} type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) try { setPhotos([...photos, await shrinkPhoto(file)]); } catch (x) { setErr((x as Error).message); } }} />
      {err && <p className="callout">{err}</p>}
      <div className="row"><button className="ios-btn" disabled={busy || !f.title.trim()}>{busy ? "Sending…" : "Send to maintenance"}</button><button type="button" className="ios-btn ghost" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}

function FinishForm({ disabled, busy, onFinish }: { disabled: boolean; busy: boolean; onFinish: (note: string) => void }) {
  const [note, setNote] = useState("");
  return (<>
    <div className="field"><label htmlFor="fin-n">Anything the host should know? <span className="muted">(optional)</span></label><textarea id="fin-n" style={{ minHeight: 64 }} value={note} onChange={(e) => setNote(e.target.value)} /></div>
    <button className="ios-btn cl-big cl-ready" disabled={disabled} onClick={() => onFinish(note)}>{busy ? "Finishing…" : "Mark guest ready ✓"}</button>
  </>);
}

/* After the clean: the report the host sees, with the Ghost Frame proof side by side. */
function Summary({ d, avg, restock, me, reopen }: { d: Detail; avg: number | null; restock: { name: string; count: number; par: number; unit: string }[] | null; me: Me; reopen: () => void }) {
  const c = d.clean;
  const low = restock ?? d.inventory.filter((i) => i.count !== null && i.count < i.par).map((i) => ({ name: i.name, count: i.count!, par: i.par, unit: i.unit }));
  const ghosts = d.media.filter((m) => m.stage === "ghost");
  const damage = d.media.filter((m) => m.stage === "damage").length;
  return (<>
    <section className="ios-card cl-done">
      <div className="cl-done-badge" aria-hidden="true">✓</div>
      <h2>Guest ready</h2>
      <p className="muted">{c.cleaner ? `Cleaned by ${c.cleaner}` : "Cleaned"}{c.finished_at ? ` · ${ago(c.finished_at)}` : ""}{d.minutes !== null ? ` · took ${hm(d.minutes)}` : ""}</p>
      <div className="cl-stats mini">
        <div className="cl-stat ready"><b>{d.tasks.filter((t) => t.done).length}/{d.tasks.length}</b><span>Tasks</span></div>
        <div className={`cl-stat ${avg !== null && avg < 80 ? "warn" : "ready"}`}><b>{avg !== null ? `${avg}%` : "–"}</b><span>Ghost Frame</span></div>
        <div className={`cl-stat ${low.length ? "warn" : "ready"}`}><b>{low.length}</b><span>To restock</span></div>
        <div className={`cl-stat ${damage ? "warn" : "ready"}`}><b>{damage}</b><span>Problems</span></div>
      </div>
      {c.finish_note && <div className="cl-brief host"><b>Note from {c.cleaner ?? "the cleaner"}</b><p>{c.finish_note}</p></div>}
      {low.length > 0 && <div className="cl-brief"><b>Restock list</b><ul>{low.map((r) => <li key={r.name}>{r.name}: {r.count} left, needs {r.par - r.count} more {r.unit}</li>)}</ul></div>}
      {damage > 0 && <p className="small">Problems found during this clean were sent to the Maintenance queue.</p>}
      {me.is_admin && <button className="ios-btn ghost" style={{ alignSelf: "flex-start" }} onClick={reopen}>Reopen this clean</button>}
    </section>
    {ghosts.length > 0 && (
      <section className="ios-card">
        <h3>Ghost Frame proof</h3>
        <p className="muted small">Each room, side by side with how it should look.</p>
        {ghosts.map((g) => {
          const r = d.refs.find((x) => x.section === g.section);
          return (
            <div key={g.id} className={`gf-card${g.ai && !g.ai.off ? (g.ai.verdict === "guest_ready" ? " good" : " check") : ""}`}>
              <div className="row" style={{ alignItems: "baseline" }}><b className="grow">{g.section}</b>{typeof g.ai?.score === "number" && <span className={`ios-pill ${g.ai.verdict === "guest_ready" ? "st-fixed" : "amber"}`}>{g.ai.score}% match</span>}</div>
              <div className="gf-pair">
                {r && <figure>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={r.url} alt={`How the ${g.section} should look`} /><figcaption>Picture perfect</figcaption></figure>}
                <figure><a href={g.url} target="_blank" rel="noreferrer">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={g.url} alt={`The ${g.section} after cleaning`} /></a><figcaption>After the clean</figcaption></figure>
              </div>
              {g.ai?.notes && g.ai.notes.length > 0 && <ul className="small">{g.ai.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
            </div>
          );
        })}
      </section>
    )}
    <details className="ios-card">
      <summary><b>Checklist</b> <span className="muted small">{d.tasks.filter((t) => t.done).length}/{d.tasks.length} done</span></summary>
      {[...new Set(d.tasks.map((t) => t.section))].map((sec) => (
        <div key={sec} className="field" style={{ gap: 4 }}><span className="label">{sec}</span>
          {d.tasks.filter((t) => t.section === sec).map((t) => <TaskRow key={t.id} t={t} cleanId={c.id} running={false} videos={false} reload={() => {}} />)}</div>
      ))}
    </details>
    {d.inventory.length > 0 && <Inventory cleanId={c.id} items={d.inventory} running={false} reload={() => {}} />}
  </>);
}

const SLOTS = Array.from({ length: 36 }, (_, i) => { const m = 360 + i * 30; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${m % 60 ? "30" : "00"}`; });

/* The host can edit any clean (past, current or future), or delete it. */
function HostControls({ d, reload }: { d: Detail; reload: () => void }) {
  const c = d.clean;
  const [f, setF] = useState({ notes: c.host_notes ?? "", date: c.scheduled_date, dueDate: c.due_date ?? "", guests: c.guests ? String(c.guests) : "", checkoutTime: c.checkout_time ?? "", checkinTime: c.checkin_time ?? "" });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const patch = async (body: Record<string, unknown>, m: string) => { setMsg(""); setBusy(true); try { await api(`/api/cleaning/cleans/${c.id}`, { method: "PATCH", body }); setMsg(m); reload(); } catch (e) { setMsg((e as Error).message); } setBusy(false); };
  const slots = (v: string) => (v && !SLOTS.includes(v) ? [v, ...SLOTS] : SLOTS);
  async function remove() {
    if (!(await confirmBox(`Delete this clean at ${d.property.name} on ${nice(c.scheduled_date)}?${c.cleaner ? ` ${c.cleaner} will be told it's no longer needed.` : ""} This can't be undone.`))) return;
    setBusy(true);
    try { await api(`/api/cleaning/cleans/${c.id}`, { method: "DELETE" }); window.location.href = "/cleaning"; } catch (e) { setMsg((e as Error).message); setBusy(false); }
  }
  const save = () => patch({ hostNotes: f.notes, dueDate: f.dueDate, guests: f.guests, checkoutTime: f.checkoutTime, checkinTime: f.checkinTime, ...(c.status !== "done" && f.date !== c.scheduled_date ? { date: f.date } : {}) }, "Changes saved.");
  return (
    <details className="ios-card cl-editbox" open>
      <summary><b>Edit this clean</b><span className="muted small">{c.cleaner ? `Assigned to ${c.cleaner}` : "Not assigned yet"}</span></summary>
      <div className="row">
        <div className="field grow"><label htmlFor="ad-c">Cleaner</label>
          <select id="ad-c" value={c.cleaner_id ?? ""} onChange={(e) => patch({ cleanerId: e.target.value || null }, "Cleaner updated.")}>
            <option value="">Not assigned</option>{d.team.map((t) => <option key={t.id} value={t.id}>{t.name}{t.cleaning_only ? " (cleaning company)" : t.is_cleaner ? " (cleaner)" : ""}</option>)}
          </select></div>
        <div className="field" style={{ flex: "1 1 160px" }}><label htmlFor="ad-d">Clean on</label><input id="ad-d" type="date" value={f.date} disabled={c.status === "done"} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
        <div className="field" style={{ flex: "1 1 160px" }}><label htmlFor="ad-n2">Next guests arrive</label><input id="ad-n2" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} /></div>
      </div>
      <div className="row">
        <div className="field" style={{ flex: "1 1 120px" }}><label htmlFor="ad-g">Guests checking in</label><select id="ad-g" value={f.guests} onChange={(e) => setF({ ...f, guests: e.target.value })}><option value="">Not sure yet</option>{Array.from({ length: 20 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} guest{n === 1 ? "" : "s"}</option>)}</select></div>
        <div className="field" style={{ flex: "1 1 120px" }}><label htmlFor="ad-o">Check-out time</label><select id="ad-o" value={f.checkoutTime} onChange={(e) => setF({ ...f, checkoutTime: e.target.value })}><option value="">Not set</option>{slots(f.checkoutTime).map((x) => <option key={x} value={x}>{x}</option>)}</select></div>
        <div className="field" style={{ flex: "1 1 120px" }}><label htmlFor="ad-i">Check-in time</label><select id="ad-i" value={f.checkinTime} onChange={(e) => setF({ ...f, checkinTime: e.target.value })}><option value="">Not set</option>{slots(f.checkinTime).map((x) => <option key={x} value={x}>{x}</option>)}</select></div>
      </div>
      <div className="field"><label htmlFor="ad-n">Notes for the cleaner</label><textarea id="ad-n" style={{ minHeight: 64 }} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="e.g. Guests had a dog: check sofas for hair. Deep clean the oven." /></div>
      <div className="row"><button className="ios-btn" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save changes"}</button>
        <Link className="ios-btn ghost" href="/cleaning/setup">Edit rooms &amp; checklist</Link>
        <button className="ios-btn ghost cl-del" disabled={busy} onClick={remove}>Delete clean</button></div>
      {msg && <p className="small muted" role="status">{msg}</p>}
    </details>
  );
}
