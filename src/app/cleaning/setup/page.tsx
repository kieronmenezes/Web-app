"use client";
import { useEffect, useState } from "react";
import StaffGate, { type Me } from "@/components/StaffGate";
import { api, shrinkPhoto } from "@/components/client";

type Task = { section: string; label: string; kind: "check" | "photo" | "video"; required: boolean };
type Item = { id?: string; name: string; par: number; unit: string };

export default function SetupPage() {
  return <StaffGate>{(me, services) => <main className="wrap"><div className="col ios cl" style={{ maxWidth: 860 }}>
    {services.videos === false && <p className="callout">Cleaners can&apos;t upload videos yet, so they can only add photos. To switch videos on, connect a Blob store to TrustiHost in Vercel (Storage → Create → Blob), then redeploy.</p>}
    <Setup me={me} /></div></main>}</StaffGate>;
}

function Setup({ me }: { me: Me }) {
  const [props, setProps] = useState<{ id: string; name: string }[]>([]);
  const [pid, setPid] = useState("");
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [all, setAll] = useState(false);
  const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ properties: { id: string; name: string }[] }>("/api/cleaning/cleans?view=done").then((d) => { setProps(d.properties); setPid(d.properties[0]?.id ?? ""); }).catch((e) => setErr(e.message)); }, []);
  useEffect(() => {
    if (!pid) return; setTasks(null); setMsg("");
    api<{ checklist: Task[]; inventory: Item[] }>(`/api/cleaning/setup?propertyId=${pid}`).then((d) => { setTasks(d.checklist); setItems(d.inventory); }).catch((e) => setErr(e.message));
  }, [pid]);
  const move = <T,>(list: T[], i: number, by: number) => { const c = [...list]; const [x] = c.splice(i, 1); c.splice(Math.max(0, Math.min(c.length, i + by)), 0, x); return c; };
  if (!me.is_admin) return <p className="callout">Only an admin can change checklists and supplies.</p>;
  if (err && !props.length) return <p className="callout">{err}</p>;
  if (!props.length) return <div className="empty">Add properties first (Properties page), then set their cleaning checklists here.</div>;
  return (<>
    <a className="cl-back" href="/cleaning">‹ Cleaning board</a>
    <div className="field" style={{ gap: 4 }}><span className="label">Cleaning Portal</span><h1>Rooms &amp; checklists</h1></div>
    <div className="field"><label htmlFor="su-p">Property</label><select id="su-p" value={pid} onChange={(e) => setPid(e.target.value)}>{props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
    {!tasks ? <p className="muted">Loading…</p> : (<>
      <section className="panel" style={{ gap: 10 }}>
        <h3>Cleaning checklist</h3>
        <p className="muted small">Tasks are grouped by room. Mark the ones cleaners must complete before they can finish (*). Video and photo tasks ask the cleaner to record before ticking.</p>
        {tasks.map((t, i) => (
          <div key={i} className="row" style={{ gap: 6, alignItems: "flex-end" }}>
            <div className="field" style={{ flex: "0 1 140px" }}>{i === 0 && <span className="small muted">Room / section</span>}<input type="text" aria-label="Room or section" value={t.section} onChange={(e) => setTasks(tasks.map((x, j) => j === i ? { ...x, section: e.target.value } : x))} /></div>
            <div className="field grow">{i === 0 && <span className="small muted">Task</span>}<input type="text" aria-label="Task" value={t.label} onChange={(e) => setTasks(tasks.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} /></div>
            <select aria-label="Type" value={t.kind} style={{ width: "auto" }} onChange={(e) => setTasks(tasks.map((x, j) => j === i ? { ...x, kind: e.target.value as Task["kind"] } : x))}><option value="check">Tick</option><option value="photo">Photo</option><option value="video">Video</option></select>
            <label className="check small"><input type="checkbox" checked={t.required} onChange={(e) => setTasks(tasks.map((x, j) => j === i ? { ...x, required: e.target.checked } : x))} />Required</label>
            <button type="button" className="btn small" aria-label="Move up" onClick={() => setTasks(move(tasks, i, -1))}>↑</button>
            <button type="button" className="btn small" aria-label="Move down" onClick={() => setTasks(move(tasks, i, 1))}>↓</button>
            <button type="button" className="btn small" aria-label="Remove task" onClick={() => setTasks(tasks.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        <button type="button" className="btn small" style={{ alignSelf: "flex-start" }} onClick={() => setTasks([...tasks, { section: tasks[tasks.length - 1]?.section ?? "General", label: "", kind: "check", required: false }])}>+ Add task</button>
      </section>
      <RoomPhotos propertyId={pid} rooms={[...new Set(tasks.map((t) => t.section.trim()).filter(Boolean))]} />
      <section className="panel" style={{ gap: 10 }}>
        <h3>Supplies to count</h3>
        <p className="muted small">Set the level to keep in the property. Cleaners count each item; anything below goes on your restock list.</p>
        {items.map((it, i) => (
          <div key={i} className="row" style={{ gap: 6, alignItems: "flex-end" }}>
            <div className="field grow">{i === 0 && <span className="small muted">Item</span>}<input type="text" aria-label="Item" value={it.name} onChange={(e) => setItems(items.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} /></div>
            <div className="field" style={{ flex: "0 1 90px" }}>{i === 0 && <span className="small muted">Keep</span>}<input type="number" min={0} aria-label="Level to keep" value={it.par} onChange={(e) => setItems(items.map((x, j) => j === i ? { ...x, par: Math.max(0, Math.floor(Number(e.target.value) || 0)) } : x))} /></div>
            <div className="field" style={{ flex: "0 1 110px" }}>{i === 0 && <span className="small muted">Unit</span>}<input type="text" aria-label="Unit" value={it.unit} placeholder="e.g. bottles" onChange={(e) => setItems(items.map((x, j) => j === i ? { ...x, unit: e.target.value } : x))} /></div>
            <button type="button" className="btn small" aria-label="Remove item" onClick={() => setItems(items.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        <button type="button" className="btn small" style={{ alignSelf: "flex-start" }} onClick={() => setItems([...items, { name: "", par: 1, unit: "" }])}>+ Add item</button>
      </section>
      {props.length > 1 && <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Use this checklist and supplies list for all {props.length} properties</label>}
      {err && <p className="callout">{err}</p>}
      {msg && <p className="callout ok">{msg}</p>}
      <button className="btn primary" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={async () => {
        setBusy(true); setErr(""); setMsg("");
        try {
          await api("/api/cleaning/setup", { method: "PUT", body: { propertyIds: all ? props.map((p) => p.id) : [pid], checklist: tasks.filter((t) => t.label.trim()), inventory: items.filter((i) => i.name.trim()) } });
          setMsg(all ? `Saved for all ${props.length} properties. New cleans use it from now on.` : "Saved. New cleans at this property use it from now on.");
        } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
      }}>{busy ? "Saving…" : "Save"}</button>
    </>)}
  </>);
}

/* Ghost Frames: the host's "picture-perfect" photo of each room. Cleaners line their camera up with it and the AI checks the match. */
function RoomPhotos({ propertyId, rooms }: { propertyId: string; rooms: string[] }) {
  const [refs, setRefs] = useState<{ section: string; url: string }[] | null>(null);
  const [busy, setBusy] = useState(""); const [err, setErr] = useState("");
  useEffect(() => { setRefs(null); api<{ refs: { section: string; url: string }[] }>(`/api/cleaning/refs?propertyId=${propertyId}`).then((d) => setRefs(d.refs)).catch((e) => setErr(e.message)); }, [propertyId]);
  async function add(room: string, file: File) {
    setBusy(room); setErr("");
    try {
      const f = new FormData(); f.set("propertyId", propertyId); f.set("section", room); f.append("photo", await shrinkPhoto(file, 1600, 0.85), "room.jpg");
      setRefs((await api<{ refs: { section: string; url: string }[] }>("/api/cleaning/refs", { form: f })).refs);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  async function remove(room: string) {
    setBusy(room); setErr("");
    try { setRefs((await api<{ refs: { section: string; url: string }[] }>(`/api/cleaning/refs?propertyId=${propertyId}&section=${encodeURIComponent(room)}`, { method: "DELETE" })).refs); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  const shown = rooms.filter((r) => !/^(on arrival|finish)$/i.test(r));
  return (
    <section className="panel" style={{ gap: 10 }}>
      <div className="row" style={{ alignItems: "center" }}><h3 className="grow">Ghost Frames</h3><span className="ios-pill st-fixed">New</span></div>
      <p className="muted small">Add a photo of each room looking exactly how guests should find it. Cleaners see it as a see-through “ghost” over their camera, line up the same shot, and our AI compares the two and tells them what to fix (a missing cushion, an unmade bed) before they leave. You get the side-by-side proof.</p>
      {err && <p className="callout">{err}</p>}
      {!refs ? <p className="muted small">Loading…</p> : (
        <div className="gf-setup">
          {shown.map((room) => {
            const r = refs.find((x) => x.section === room);
            const id = `ref-${room.replace(/[^a-z0-9]/gi, "-")}`;
            return (
              <div key={room} className={`gf-slot${r ? " set" : ""}`}>
                {r ? <img src={r.url} alt={`How the ${room} should look`} /> : <label htmlFor={id} className="gf-empty">＋<span>Add photo</span></label>}
                <div className="gf-slot-foot"><b>{room}</b>
                  {busy === room ? <span className="spin" /> : r ? <span className="row" style={{ gap: 6 }}><label htmlFor={id} className="linkish small">Replace</label><button type="button" className="linkish small" onClick={() => remove(room)}>Remove</button></span> : null}
                </div>
                <input id={id} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) add(room, f); }} />
              </div>
            );
          })}
        </div>
      )}
      <p className="muted small">Rooms come from your checklist sections. Save the checklist first if you&apos;ve just added a room.</p>
    </section>
  );
}
