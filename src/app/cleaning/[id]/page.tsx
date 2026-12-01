"use client";
import { use, useCallback, useEffect, useState } from "react";
import { upload } from "@vercel/blob/client";
import StaffGate, { type Me, type Services } from "@/components/StaffGate";
import { api, ago, shrinkPhoto } from "@/components/client";
import { CATEGORIES } from "@/lib/categories";

type Media = { id: string; task_id: string | null; stage: string; kind: string; mime: string; url: string; created_at: string };
type Task = { id: string; section: string; label: string; kind: "check" | "photo" | "video"; required: boolean; done: boolean; done_at: string | null; done_by_name: string | null; note: string | null; media: Media[] };
type Item = { id: string; name: string; par: number; unit: string; count: number | null };
type Detail = {
  clean: { id: string; property_id: string; scheduled_date: string; due_date: string | null; status: string; cleaner_id: string | null; cleaner: string | null; host_notes: string | null;
    guests: number | null; nights: number | null; guest_name: string | null; started_at: string | null; finished_at: string | null; finish_note: string | null };
  property: { name: string; city: string; address: string; notes: string };
  tasks: Task[]; preview: { section: string; label: string; kind: string; required: boolean }[]; media: Media[]; inventory: Item[];
  focus: { reported: { id: string; title: string; status: string; created_at: string }[]; lastLow: { name: string; count: number; par: number }[] };
  problems: string[]; team: { id: string; name: string; is_cleaner: boolean }[];
};

const nice = (s: string) => new Date(s + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export default function CleanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <StaffGate>{(me, services) => <main className="wrap"><div className="col"><Clean id={id} me={me} services={services} /></div></main>}</StaffGate>;
}

function Clean({ id, me, services }: { id: string; me: Me; services: Services }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState<{ name: string; count: number; par: number; unit: string }[] | null>(null);
  const load = useCallback(() => api<Detail>(`/api/cleaning/cleans/${id}`).then((x) => { setD(x); setErr(""); }).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  const act = async (label: string, fn: () => Promise<unknown>) => { setBusy(label); setErr(""); try { await fn(); await load(); } catch (e) { setErr((e as Error).message); } finally { setBusy(""); } };

  if (!d) return err ? <p className="callout">{err}</p> : <p className="muted">Loading clean…</p>;
  const c = d.clean;
  const running = c.status === "in_progress";
  const sections = [...new Set(d.tasks.map((t) => t.section))];
  const doneCount = d.tasks.filter((t) => t.done).length;

  return (<>
    <a className="btn small" href="/cleaning" style={{ alignSelf: "flex-start" }}>← All cleans</a>
    <section className="hero-band" style={{ gap: 6 }}>
      <span className="label">{c.status === "done" ? "Finished" : running ? "Cleaning now" : "Turnover clean"}</span>
      <h1>{d.property.name}</h1>
      <p>{nice(c.scheduled_date)}{d.property.address ? ` · ${d.property.address}` : ""}</p>
      {c.due_date && <p style={{ fontWeight: 800 }}>{c.due_date <= c.scheduled_date ? "⚠ Next guests arrive the same day" : `Next guests arrive ${nice(c.due_date)}`}</p>}
    </section>

    <section className="panel" style={{ gap: 10 }}>
      <h3>Focus on</h3>
      {c.host_notes && <p className="callout" style={{ whiteSpace: "pre-wrap" }}><b>From the host:</b> {c.host_notes}</p>}
      <dl className="facts">
        {c.guest_name && <><dt>Last guest</dt><dd>{c.guest_name}</dd></>}
        {c.guests ? <><dt>Stay</dt><dd>{c.guests} guest{c.guests === 1 ? "" : "s"}{c.nights ? ` · ${c.nights} night${c.nights === 1 ? "" : "s"}` : ""} (check towels and linen for {c.guests})</dd></> : c.nights ? <><dt>Stay</dt><dd>{c.nights} nights</dd></> : null}
        <dt>Cleaner</dt><dd>{c.cleaner ?? "Not assigned yet"}</dd>
      </dl>
      {d.focus.reported.length > 0 && (<div className="field" style={{ gap: 4 }}>
        <b className="small">Reported during or before this stay (check these):</b>
        <ul style={{ margin: 0, paddingLeft: 18 }}>{d.focus.reported.map((r) => <li key={r.id}>{r.title} <span className="muted small">({r.status === "fixed" || r.status === "resolved" ? "fixed" : "still open"} · {ago(r.created_at)})</span></li>)}</ul>
      </div>)}
      {d.focus.lastLow.length > 0 && <p className="small"><b>Low last time:</b> {d.focus.lastLow.map((l) => `${l.name} (${l.count}/${l.par})`).join(", ")}. Check these were restocked.</p>}
      {!c.host_notes && !d.focus.reported.length && !d.focus.lastLow.length && <p className="muted small">Nothing special reported. Follow the checklist.</p>}
      {d.property.notes && <details><summary className="small">Property notes</summary><p className="small" style={{ whiteSpace: "pre-wrap" }}>{d.property.notes}</p></details>}
    </section>

    {me.is_admin && c.status !== "done" && <AdminBox d={d} reload={load} />}

    {err && <p className="callout">{err}</p>}

    {c.status === "scheduled" && (
      <section className="panel">
        <button className="btn primary big" disabled={!!busy} onClick={() => act("start", () => api(`/api/cleaning/cleans/${id}/start`, { body: {} }))}>{busy === "start" ? "Starting…" : "Start clean"}</button>
        <p className="muted small">Start when you arrive. The first job is a video walkthrough of how you found the property.</p>
        {d.preview.length > 0 && <details><summary className="small">Preview the checklist ({d.preview.length} tasks)</summary><ul className="small" style={{ paddingLeft: 18 }}>{d.preview.map((p, i) => <li key={i}>{p.section}: {p.label}{p.kind !== "check" ? ` (${p.kind})` : ""}{p.required ? " *" : ""}</li>)}</ul></details>}
      </section>
    )}

    {d.tasks.length > 0 && (
      <section className="panel" style={{ gap: 14 }}>
        <div className="row"><h3 className="grow">Checklist</h3><span className="pill s-troubleshooting">{doneCount}/{d.tasks.length} done</span></div>
        <div className="progress"><span style={{ width: `${(doneCount / d.tasks.length) * 100}%` }} /></div>
        {sections.map((sec) => (
          <div key={sec} className="field" style={{ gap: 6 }}>
            <span className="label">{sec}</span>
            {d.tasks.filter((t) => t.section === sec).map((t) => <TaskRow key={t.id} t={t} cleanId={id} running={running} videos={!!services.videos} reload={load} />)}
          </div>
        ))}
      </section>
    )}

    {(running || c.status === "done") && d.inventory.length > 0 && <Inventory cleanId={id} items={d.inventory} running={running} reload={load} />}

    {running && <Damage cleanId={id} />}

    {running && (
      <section className="panel">
        <h3>Finish</h3>
        {d.problems.length > 0 ? <div className="callout"><b>Still to do before finishing:</b><ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{d.problems.map((p) => <li key={p}>{p}</li>)}</ul></div>
          : <p className="callout ok">Everything&apos;s done. Ready to finish.</p>}
        <FinishForm disabled={!!busy || d.problems.length > 0} onFinish={(note) => act("finish", async () => { const r = await api<{ restock: { name: string; count: number; par: number; unit: string }[] }>(`/api/cleaning/cleans/${id}/finish`, { body: { note } }); setDone(r.restock); })} />
      </section>
    )}

    {c.status === "done" && (
      <section className="panel">
        <h3>Finished {c.finished_at ? ago(c.finished_at) : ""}</h3>
        {c.finish_note && <p style={{ whiteSpace: "pre-wrap" }}>{c.finish_note}</p>}
        {(done ?? d.inventory.filter((i) => i.count !== null && i.count < i.par)).length > 0 ? (
          <div className="callout"><b>Restock list:</b><ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{(done ?? d.inventory.filter((i) => i.count !== null && i.count < i.par).map((i) => ({ name: i.name, count: i.count!, par: i.par, unit: i.unit }))).map((r) => <li key={r.name}>{r.name}: {r.count} left, needs {r.par - r.count} more {r.unit}</li>)}</ul></div>
        ) : <p className="muted small">Nothing needs restocking.</p>}
        {d.media.filter((m) => m.stage === "damage").length > 0 && <p className="small">Damage was reported to the Maintenance queue during this clean.</p>}
        {me.is_admin && <button className="btn small" style={{ alignSelf: "flex-start" }} onClick={() => act("reopen", () => api(`/api/cleaning/cleans/${id}`, { method: "PATCH", body: { reopen: true } }))}>Reopen this clean</button>}
      </section>
    )}
  </>);
}

function TaskRow({ t, cleanId, running, videos, reload }: { t: Task; cleanId: string; running: boolean; videos: boolean; reload: () => void }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const stage = /before|arriv|start/i.test(t.label) ? "before" : /after|finish/i.test(t.label) ? "after" : "other";
  const wantsVideo = t.kind === "video" && videos;
  const input = `t-${t.id}`;
  async function add(file: File) {
    setErr("");
    try {
      if (file.type.startsWith("video/")) {
        const ext = (file.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "mp4";
        const access = (await api<{ videos?: { access: "public" | "private" } }>(`/api/cleaning/video-access`).catch(() => ({ videos: { access: "private" as const } }))).videos?.access ?? "private";
        setBusy("Uploading video…");
        const blob = await upload(`cleans/${cleanId}/${t.id}.${ext}`, file, {
          access, handleUploadUrl: "/api/uploads/clean-video", clientPayload: JSON.stringify({ cleanId }), multipart: file.size > 20 * 1024 * 1024,
          onUploadProgress: ({ percentage }) => setBusy(`Uploading video… ${Math.round(percentage)}%`),
        });
        await api(`/api/cleaning/cleans/${cleanId}/media`, { body: { url: blob.url, pathname: blob.pathname, taskId: t.id, stage } });
      } else {
        setBusy("Uploading photo…");
        const f = new FormData(); f.set("taskId", t.id); f.set("stage", stage); f.append("photo", await shrinkPhoto(file), "photo.jpg");
        await api(`/api/cleaning/cleans/${cleanId}/media`, { form: f });
      }
      reload();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  return (
    <div className={`task${t.done ? " done" : ""}`}>
      {t.kind === "check" ? (
        <label className="check" style={{ alignItems: "flex-start", flex: 1 }}>
          <input type="checkbox" checked={t.done} disabled={!running || !!busy} style={{ marginTop: 4, width: 20, height: 20 }} onChange={async (e) => {
            setBusy("…"); setErr("");
            try { await api(`/api/cleaning/cleans/${cleanId}/tasks/${t.id}`, { body: { done: e.target.checked } }); reload(); } catch (x) { setErr((x as Error).message); } finally { setBusy(""); }
          }} />
          <span>{t.label}{t.required && <b title="Required" style={{ color: "var(--red)" }}> *</b>}</span>
        </label>
      ) : (
        <div className="field" style={{ flex: 1, gap: 6 }}>
          <span>{t.kind === "video" ? "🎥 " : "📷 "}{t.label}{t.required && <b title="Required" style={{ color: "var(--red)" }}> *</b>}</span>
          {t.media.length > 0 && <div className="photos">{t.media.map((m) => m.kind === "video"
            ? <video key={m.id} src={m.url} controls playsInline preload="metadata" style={{ width: "100%", maxHeight: 220, borderRadius: 10, background: "#000", gridColumn: "span 2" }} />
            : <a key={m.id} className="ph" href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt={t.label} /></a>)}</div>}
          {running && <>
            <label className="btn small" htmlFor={input} style={{ alignSelf: "flex-start" }}>{busy || (t.media.length ? "Add another" : wantsVideo ? "Record or add video" : "Take or add photo")}</label>
            <input id={input} type="file" hidden accept={wantsVideo ? "video/*" : "image/*"} capture="environment" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) add(f); }} />
            {t.kind === "video" && !videos && <span className="muted small">Video uploads aren&apos;t switched on yet, so take photos of each room instead.</span>}
          </>}
        </div>
      )}
      {t.done && t.done_by_name && <span className="muted small" style={{ whiteSpace: "nowrap" }}>✓ {t.done_by_name.split(" ")[0]}</span>}
      {err && <p className="callout small" style={{ flexBasis: "100%" }}>{err}</p>}
    </div>
  );
}

function Inventory({ cleanId, items, running, reload }: { cleanId: string; items: Item[]; running: boolean; reload: () => void }) {
  const [counts, setCounts] = useState<Record<string, string>>(() => Object.fromEntries(items.map((i) => [i.id, i.count === null ? "" : String(i.count)])));
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const counted = items.filter((i) => i.count !== null).length;
  return (
    <section className="panel" style={{ gap: 10 }}>
      <div className="row"><h3 className="grow">Inventory check</h3><span className="pill s-troubleshooting">{counted}/{items.length} counted</span></div>
      <p className="muted small">Count what&apos;s in the property now. Anything under the target goes on the host&apos;s restock list.</p>
      <div className="inv">
        {items.map((i) => {
          const v = counts[i.id]; const n = v === "" ? null : Number(v); const low = n !== null && n < i.par;
          return (
            <div key={i.id} className={`inv-row${low ? " low" : ""}`}>
              <label htmlFor={`inv-${i.id}`} className="grow">{i.name}<span className="muted small"> · keep {i.par}{i.unit ? ` ${i.unit}` : ""}</span></label>
              {running ? <div className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
                <button type="button" className="btn small" aria-label={`One fewer ${i.name}`} onClick={() => setCounts({ ...counts, [i.id]: String(Math.max(0, (n ?? 0) - 1)) })}>−</button>
                <input id={`inv-${i.id}`} type="number" inputMode="numeric" min={0} value={v} onChange={(e) => setCounts({ ...counts, [i.id]: e.target.value.replace(/[^0-9]/g, "") })} style={{ width: 70, textAlign: "center" }} />
                <button type="button" className="btn small" aria-label={`One more ${i.name}`} onClick={() => setCounts({ ...counts, [i.id]: String((n ?? 0) + 1) })}>+</button>
              </div> : <b>{i.count ?? "–"}</b>}
              {low && <span className="pill s-escalated">Restock {i.par - n!}</span>}
            </div>
          );
        })}
      </div>
      {err && <p className="callout">{err}</p>}
      {msg && <p className="callout ok">{msg}</p>}
      {running && <button className="btn primary" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={async () => {
        setBusy(true); setErr(""); setMsg("");
        try {
          const r = await api<{ restock: unknown[] }>(`/api/cleaning/cleans/${cleanId}/inventory`, { body: { counts: Object.entries(counts).filter(([, v]) => v !== "").map(([itemId, v]) => ({ itemId, count: Number(v) })) } });
          setMsg(r.restock.length ? `Saved. ${r.restock.length} item${r.restock.length === 1 ? "" : "s"} added to the restock list.` : "Saved. Everything is stocked."); reload();
        } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
      }}>{busy ? "Saving…" : "Save counts"}</button>}
    </section>
  );
}

function Damage({ cleanId }: { cleanId: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: "", category: "Other", description: "" });
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [sent, setSent] = useState("");
  if (!open) return <section className="panel" style={{ gap: 8 }}>{sent && <p className="callout ok">{sent}</p>}<button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}>⚠ Report damage or something broken</button></section>;
  return (
    <form className="panel" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try {
        const form = new FormData(); form.set("title", f.title); form.set("category", f.category); form.set("description", f.description);
        photos.forEach((p, i) => form.append("photos", p, `damage-${i}.jpg`));
        const r = await api<{ ref: number }>(`/api/cleaning/cleans/${cleanId}/damage`, { form });
        setSent(`Sent to the Maintenance queue as MX-${String(r.ref).padStart(4, "0")}. The team has been alerted.`); setOpen(false); setF({ title: "", category: "Other", description: "" }); setPhotos([]);
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <h3>Report damage</h3>
      <div className="field"><label htmlFor="dm-t">What&apos;s wrong?</label><input id="dm-t" type="text" maxLength={100} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Cracked mirror in bathroom" /></div>
      <div className="field"><span className="flabel">Type</span><div className="chips">{CATEGORIES.map((c) => <button key={c} type="button" className="chip" aria-pressed={f.category === c} onClick={() => setF({ ...f, category: c })}>{c}</button>)}</div></div>
      <div className="field"><label htmlFor="dm-d">Details <span className="muted">(optional)</span></label><textarea id="dm-d" style={{ minHeight: 70 }} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
      <div className="photos">
        {photos.map((p, i) => <div className="ph" key={i}><img src={URL.createObjectURL(p)} alt={`Damage photo ${i + 1}`} /></div>)}
        {photos.length < 4 && <label className="addph" htmlFor="dm-ph">+ Photo</label>}
      </div>
      <input id="dm-ph" type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) try { setPhotos([...photos, await shrinkPhoto(file)]); } catch (x) { setErr((x as Error).message); } }} />
      {err && <p className="callout">{err}</p>}
      <div className="row"><button className="btn primary" disabled={busy || !f.title.trim()}>{busy ? "Sending…" : "Send to Maintenance"}</button><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}

function FinishForm({ disabled, onFinish }: { disabled: boolean; onFinish: (note: string) => void }) {
  const [note, setNote] = useState("");
  return (<>
    <div className="field"><label htmlFor="fin-n">Anything the host should know? <span className="muted">(optional)</span></label><textarea id="fin-n" style={{ minHeight: 70 }} value={note} onChange={(e) => setNote(e.target.value)} /></div>
    <button className="btn primary big" disabled={disabled} onClick={() => onFinish(note)}>Finish clean</button>
  </>);
}

function AdminBox({ d, reload }: { d: Detail; reload: () => void }) {
  const [notes, setNotes] = useState(d.clean.host_notes ?? "");
  const [msg, setMsg] = useState("");
  const patch = async (body: Record<string, unknown>, m: string) => { setMsg(""); try { await api(`/api/cleaning/cleans/${d.clean.id}`, { method: "PATCH", body }); setMsg(m); reload(); } catch (e) { setMsg((e as Error).message); } };
  return (
    <details className="panel" open={!d.clean.cleaner_id}>
      <summary style={{ fontWeight: 800, cursor: "pointer" }}>Host controls</summary>
      <div className="field"><label htmlFor="ad-c">Cleaner</label>
        <select id="ad-c" value={d.clean.cleaner_id ?? ""} onChange={(e) => patch({ cleanerId: e.target.value || null }, "Cleaner updated.")}>
          <option value="">Not assigned</option>{d.team.map((t) => <option key={t.id} value={t.id}>{t.name}{t.is_cleaner ? " (cleaner)" : ""}</option>)}
        </select></div>
      <div className="field"><label htmlFor="ad-n">Notes for the cleaner</label><textarea id="ad-n" style={{ minHeight: 70 }} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Guests had a dog: check for hair on sofas. Deep clean the oven." /></div>
      <div className="row"><button className="btn small primary" onClick={() => patch({ hostNotes: notes }, "Notes saved.")}>Save notes</button>
        {d.clean.status === "scheduled" && <button className="btn small" onClick={() => patch({ cancel: true }, "Clean cancelled.")}>Cancel this clean</button>}</div>
      {msg && <p className="small muted">{msg}</p>}
    </details>
  );
}
